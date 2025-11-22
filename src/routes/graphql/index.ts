import { FastifyPluginAsyncTypebox } from '@fastify/type-provider-typebox';
import { createGqlResponseSchema, gqlResponseSchema } from './schemas.js';
import {
  GraphQLFloat,
  GraphQLObjectType,
  GraphQLNonNull,
  GraphQLInt,
  GraphQLBoolean,
  GraphQLString,
  GraphQLList,
  GraphQLResolveInfo,
  GraphQLInputObjectType,
  GraphQLSchema,
  DocumentNode,
  validate,
  parse,
  execute,
} from 'graphql';
import { PrismaClient, User, Profile, Post, MemberType } from '@prisma/client';
import { UUIDType } from './types/uuid.js';
import { parseResolveInfo, ResolveTree } from 'graphql-parse-resolve-info';
import DataLoader from 'dataloader';
import depthLimit from 'graphql-depth-limit';

type Context = {
  prisma: PrismaClient;
  loaders: {
    subscribedToLoader: DataLoader<string, User[]>;
    userSubscribedToLoader: DataLoader<string, User[]>;
  };
};

type UserWithRelations = User & {
  subscribedToUser?: User[];
  userSubscribedTo?: User[];
  profile?: Profile | null;
  posts?: Post[];
};

type ProfileWithRelations = Profile & {
  memberType?: MemberType;
  user?: User;
};

type PostWithRelations = Post & {
  author?: User;
};

async function batchSubscribedTo(
  prisma: PrismaClient,
  keys: readonly string[],
): Promise<User[][]> {
  const ids = Array.from(keys);
  const relations = await prisma.subscribersOnAuthors.findMany({
    where: { subscriberId: { in: ids } },
    include: { author: true },
  });

  const map = new Map<string, User[]>();
  for (const key of ids) {
    map.set(key, []);
  }
  for (const relation of relations) {
    const arr = map.get(relation.subscriberId);
    if (arr) arr.push(relation.author);
  }
  return ids.map((key) => map.get(key) ?? []);
}

async function batchUserSubscribedTo(
  prisma: PrismaClient,
  keys: readonly string[],
): Promise<User[][]> {
  const ids = Array.from(keys);
  const relations = await prisma.subscribersOnAuthors.findMany({
    where: { authorId: { in: ids } },
    include: { subscriber: true },
  });

  const map = new Map<string, User[]>();
  for (const key of ids) {
    map.set(key, []);
  }
  for (const relation of relations) {
    const arr = map.get(relation.authorId);
    if (arr) arr.push(relation.subscriber);
  }
  return ids.map((key) => map.get(key) ?? []);
}

const plugin: FastifyPluginAsyncTypebox = async (fastify) => {
  const { prisma } = fastify;

  const MemberTypeSchema = new GraphQLObjectType({
    name: 'Member',
    fields: {
      id: { type: new GraphQLNonNull(UUIDType) },
      discount: { type: new GraphQLNonNull(GraphQLFloat) },
      postsLimitPerMonth: { type: new GraphQLNonNull(GraphQLInt) },
    },
  });

  const PostType: GraphQLObjectType = new GraphQLObjectType({
    name: 'Post',
    fields: () => ({
      id: { type: new GraphQLNonNull(UUIDType) },
      title: { type: new GraphQLNonNull(GraphQLString) },
      content: { type: new GraphQLNonNull(GraphQLString) },
      author: { type: UserType },
    }),
  });

  const ProfileType: GraphQLObjectType = new GraphQLObjectType({
    name: 'Profile',
    fields: () => ({
      id: { type: new GraphQLNonNull(UUIDType) },
      isMale: { type: new GraphQLNonNull(GraphQLBoolean) },
      yearOfBirth: { type: new GraphQLNonNull(GraphQLInt) },
      memberType: { type: MemberTypeSchema },
      user: { type: UserType },
    }),
  });

  const UserType: GraphQLObjectType = new GraphQLObjectType({
    name: 'User',
    fields: () => ({
      id: { type: new GraphQLNonNull(UUIDType) },
      name: { type: new GraphQLNonNull(GraphQLString) },
      balance: { type: new GraphQLNonNull(GraphQLFloat) },
      profile: { type: ProfileType },
      posts: { type: new GraphQLNonNull(new GraphQLList(new GraphQLNonNull(PostType))) },
      userSubscribedTo: {
        type: new GraphQLNonNull(new GraphQLList(new GraphQLNonNull(UserType))),
        resolve: async (parent: UserWithRelations, _args: unknown, context: Context) => {
          if (parent.userSubscribedTo) return parent.userSubscribedTo;
          return context.loaders.subscribedToLoader.load(parent.id);
        },
      },
      subscribedToUser: {
        type: new GraphQLNonNull(new GraphQLList(new GraphQLNonNull(UserType))),
        resolve: async (parent: UserWithRelations, _args: unknown, context: Context) => {
          if (parent.subscribedToUser) return parent.subscribedToUser;
          return context.loaders.userSubscribedToLoader.load(parent.id);
        },
      },
    }),
  });

  const CreateUserInput: GraphQLInputObjectType = new GraphQLInputObjectType({
    name: 'CreateUserInput',
    fields: {
      name: { type: new GraphQLNonNull(GraphQLString) },
      balance: { type: new GraphQLNonNull(GraphQLFloat) },
    },
  });

  const ChangeUserInput: GraphQLInputObjectType = new GraphQLInputObjectType({
    name: 'ChangeUserInput',
    fields: {
      name: { type: GraphQLString },
      balance: { type: GraphQLFloat },
    },
  });

  const CreateProfileInput: GraphQLInputObjectType = new GraphQLInputObjectType({
    name: 'CreateProfileInput',
    fields: {
      isMale: { type: new GraphQLNonNull(GraphQLBoolean) },
      yearOfBirth: { type: new GraphQLNonNull(GraphQLInt) },
      memberTypeId: { type: new GraphQLNonNull(UUIDType) },
      userId: { type: new GraphQLNonNull(UUIDType) },
    },
  });

  const ChangeProfileInput: GraphQLInputObjectType = new GraphQLInputObjectType({
    name: 'ChangeProfileInput',
    fields: {
      isMale: { type: GraphQLBoolean },
      yearOfBirth: { type: GraphQLInt },
      memberTypeId: { type: UUIDType },
    },
  });

  const CreatePostInput: GraphQLInputObjectType = new GraphQLInputObjectType({
    name: 'CreatePostInput',
    fields: {
      title: { type: new GraphQLNonNull(GraphQLString) },
      content: { type: new GraphQLNonNull(GraphQLString) },
      authorId: { type: new GraphQLNonNull(UUIDType) },
    },
  });

  const ChangePostInput: GraphQLInputObjectType = new GraphQLInputObjectType({
    name: 'ChangePostInput',
    fields: {
      title: { type: GraphQLString },
      content: { type: GraphQLString },
    },
  });

  const Query: GraphQLObjectType = new GraphQLObjectType({
    name: 'RootQueryType',
    fields: {
      users: {
        type: new GraphQLNonNull(new GraphQLList(new GraphQLNonNull(UserType))),
        resolve: async (
          _parent: unknown,
          _args: unknown,
          context: Context,
          info: GraphQLResolveInfo,
        ) => {
          const parsed = parseResolveInfo(info) as ResolveTree;
          const userFields = parsed.fieldsByTypeName.User;

          const needUserSubscribedTo = !!userFields?.userSubscribedTo;
          const needSubscribedToUser = !!userFields?.subscribedToUser;

          const include: {
            userSubscribedTo?: boolean;
            subscribedToUser?: boolean;
          } = {};

          if (needUserSubscribedTo) {
            include.userSubscribedTo = true;
          }
          if (needSubscribedToUser) {
            include.subscribedToUser = true;
          }

          const queryOptions: {
            include?: {
              userSubscribedTo?: boolean;
              subscribedToUser?: boolean;
            };
          } = {};

          if (Object.keys(include).length > 0) {
            queryOptions.include = include;
          }

          console.log(
            'Making Prisma query with options:',
            JSON.stringify(queryOptions, null, 2),
          );

          const users = (await context.prisma.user.findMany(
            queryOptions,
          )) as UserWithRelations[];

          const subLoader = context.loaders.subscribedToLoader;
          const userSubLoader = context.loaders.userSubscribedToLoader;

          for (const user of users) {
            if (user.subscribedToUser) {
              subLoader.prime(user.id, user.subscribedToUser);
            }
            if (user.userSubscribedTo) {
              userSubLoader.prime(user.id, user.userSubscribedTo);
            }
          }
          return users;
        },
      },
      user: {
        type: UserType,
        args: {
          id: { type: new GraphQLNonNull(UUIDType) },
        },
        resolve: async (
          _parent: unknown,
          args: { id: string },
          context: Context,
          info: GraphQLResolveInfo,
        ) => {
          const parsed = parseResolveInfo(info) as ResolveTree;
          const userFields = parsed.fieldsByTypeName.User;

          const needUserSubscribedTo = !!userFields?.userSubscribedTo;
          const needSubscribedToUser = !!userFields?.subscribedToUser;

          const include: {
            userSubscribedTo?: boolean;
            subscribedToUser?: boolean;
          } = {};

          include.userSubscribedTo = needUserSubscribedTo;
          include.subscribedToUser = needSubscribedToUser;

          const queryOptions: {
            where: { id: string };
            include?: {
              userSubscribedTo?: boolean;
              subscribedToUser?: boolean;
            };
          } = {
            where: { id: args.id },
          };

          if (Object.keys(include).length > 0) {
            queryOptions.include = include;
          }

          const user = (await context.prisma.user.findUnique(
            queryOptions,
          )) as UserWithRelations | null;

          if (user) {
            if (user.subscribedToUser) {
              context.loaders.subscribedToLoader.prime(user.id, user.subscribedToUser);
            }
            if (user.userSubscribedTo) {
              context.loaders.userSubscribedToLoader.prime(
                user.id,
                user.userSubscribedTo,
              );
            }
          }
          return user;
        },
      },
      posts: {
        type: new GraphQLList(PostType),
        resolve: async () =>
          prisma.post.findMany({ include: { author: true } }) as Promise<
            PostWithRelations[]
          >,
      },
      post: {
        type: PostType,
        args: { id: { type: new GraphQLNonNull(UUIDType) } },
        resolve: async (_parent: unknown, args: { id: string }) =>
          prisma.post.findUnique({
            where: { id: args.id },
            include: { author: true },
          }) as Promise<PostWithRelations | null>,
      },
      profiles: {
        type: new GraphQLList(ProfileType),
        resolve: async () =>
          prisma.profile.findMany({
            include: { memberType: true, user: true },
          }) as Promise<ProfileWithRelations[]>,
      },
      profile: {
        type: ProfileType,
        args: { id: { type: new GraphQLNonNull(UUIDType) } },
        resolve: async (_parent: unknown, args: { id: string }) =>
          prisma.profile.findUnique({
            where: { id: args.id },
            include: { memberType: true, user: true },
          }) as Promise<ProfileWithRelations | null>,
      },
      memberTypes: {
        type: new GraphQLList(MemberTypeSchema),
        resolve: async () => prisma.memberType.findMany(),
      },
      memberType: {
        type: MemberTypeSchema,
        args: { id: { type: new GraphQLNonNull(UUIDType) } },
        resolve: async (_parent: unknown, args: { id: string }) =>
          prisma.memberType.findUnique({ where: { id: args.id } }),
      },
    },
  });

  const Mutation: GraphQLObjectType = new GraphQLObjectType({
    name: 'Mutation',
    fields: {
      createUser: {
        type: new GraphQLNonNull(UserType),
        args: { dto: { type: new GraphQLNonNull(CreateUserInput) } },
        resolve: (_parent: unknown, args: { dto: { name: string; balance: number } }) =>
          prisma.user.create({ data: args.dto }),
      },
      changeUser: {
        type: new GraphQLNonNull(UserType),
        args: {
          id: { type: new GraphQLNonNull(UUIDType) },
          dto: { type: new GraphQLNonNull(ChangeUserInput) },
        },
        resolve: (
          _parent: unknown,
          args: { id: string; dto: Partial<{ name: string; balance: number }> },
        ) => prisma.user.update({ where: { id: args.id }, data: args.dto }),
      },
      deleteUser: {
        type: new GraphQLNonNull(GraphQLString),
        args: { id: { type: new GraphQLNonNull(UUIDType) } },
        resolve: async (_parent: unknown, args: { id: string }) => {
          await prisma.user.delete({ where: { id: args.id } });
          return 'OK';
        },
      },
      createProfile: {
        type: new GraphQLNonNull(ProfileType),
        args: { dto: { type: new GraphQLNonNull(CreateProfileInput) } },
        resolve: (
          _parent: unknown,
          args: {
            dto: {
              isMale: boolean;
              yearOfBirth: number;
              memberTypeId: string;
              userId: string;
            };
          },
        ) => prisma.profile.create({ data: args.dto }),
      },
      changeProfile: {
        type: new GraphQLNonNull(ProfileType),
        args: {
          id: { type: new GraphQLNonNull(UUIDType) },
          dto: { type: new GraphQLNonNull(ChangeProfileInput) },
        },
        resolve: (
          _parent: unknown,
          args: {
            id: string;
            dto: Partial<{
              isMale: boolean;
              yearOfBirth: number;
              memberTypeId: string;
            }>;
          },
        ) => prisma.profile.update({ where: { id: args.id }, data: args.dto }),
      },
      deleteProfile: {
        type: new GraphQLNonNull(GraphQLString),
        args: { id: { type: new GraphQLNonNull(UUIDType) } },
        resolve: async (_parent: unknown, args: { id: string }) => {
          await prisma.profile.delete({ where: { id: args.id } });
          return 'OK';
        },
      },
      createPost: {
        type: new GraphQLNonNull(PostType),
        args: { dto: { type: new GraphQLNonNull(CreatePostInput) } },
        resolve: (
          _parent: unknown,
          args: { dto: { title: string; content: string; authorId: string } },
        ) => prisma.post.create({ data: args.dto }),
      },
      changePost: {
        type: new GraphQLNonNull(PostType),
        args: {
          id: { type: new GraphQLNonNull(UUIDType) },
          dto: { type: new GraphQLNonNull(ChangePostInput) },
        },
        resolve: (
          _parent: unknown,
          args: { id: string; dto: Partial<{ title: string; content: string }> },
        ) => prisma.post.update({ where: { id: args.id }, data: args.dto }),
      },
      deletePost: {
        type: new GraphQLNonNull(GraphQLString),
        args: { id: { type: new GraphQLNonNull(UUIDType) } },
        resolve: async (_parent: unknown, args: { id: string }) => {
          await prisma.post.delete({ where: { id: args.id } });
          return 'OK';
        },
      },
      subscribeTo: {
        type: new GraphQLNonNull(GraphQLString),
        args: {
          userId: { type: new GraphQLNonNull(UUIDType) },
          authorId: { type: new GraphQLNonNull(UUIDType) },
        },
        resolve: async (_parent: unknown, args: { userId: string; authorId: string }) => {
          await prisma.subscribersOnAuthors.create({
            data: { subscriberId: args.userId, authorId: args.authorId },
          });
          return 'OK';
        },
      },
      unsubscribeFrom: {
        type: new GraphQLNonNull(GraphQLString),
        args: {
          userId: { type: new GraphQLNonNull(UUIDType) },
          authorId: { type: new GraphQLNonNull(UUIDType) },
        },
        resolve: async (_parent: unknown, args: { userId: string; authorId: string }) => {
          await prisma.subscribersOnAuthors.delete({
            where: {
              subscriberId_authorId: {
                subscriberId: args.userId,
                authorId: args.authorId,
              },
            },
          });
          return 'OK';
        },
      },
    },
  });

  const schema = new GraphQLSchema({
    query: Query,
    mutation: Mutation,
  });

  fastify.route({
    url: '/',
    method: 'POST',
    schema: {
      ...createGqlResponseSchema,
      response: {
        200: gqlResponseSchema,
      },
    },
    async handler(req) {
      const subscribedToLoader = new DataLoader<string, User[]>((keys) =>
        batchSubscribedTo(prisma, keys),
      );
      const userSubscribedToLoader = new DataLoader<string, User[]>((keys) =>
        batchUserSubscribedTo(prisma, keys),
      );

      const context: Context = {
        prisma,
        loaders: { subscribedToLoader, userSubscribedToLoader },
      };

      const source = String(req.body.query ?? '');
      let document: DocumentNode;
      try {
        document = parse(source);
      } catch (err) {
        return { errors: [err] };
      }

      const validationErrors = validate(schema, document, [depthLimit(5)]);

      if (validationErrors.length > 0) {
        return { errors: validationErrors };
      }

      const result = await execute({
        schema,
        document,
        variableValues: req.body.variables,
        contextValue: context,
      });
      return result;
    },
  });
};

export default plugin;
