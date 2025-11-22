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
  GraphQLSchema,
  DocumentNode,
  validate,
  parse,
  execute,
  GraphQLInputObjectType,
  GraphQLEnumType,
} from 'graphql';
import { PrismaClient, User, Profile, Post, MemberType } from '@prisma/client';
import { UUIDType } from './types/uuid.js';
import { parseResolveInfo, ResolveTree } from 'graphql-parse-resolve-info';
import DataLoader from 'dataloader';
import depthLimit from 'graphql-depth-limit';

type Context = {
  prisma: PrismaClient;
  loaders: {
    subscribedToUserLoader: DataLoader<string, User[]>;
    userSubscribedToLoader: DataLoader<string, User[]>;
    userPostsLoader: DataLoader<string, Post[]>;
    profileMemberTypeLoader: DataLoader<string, MemberType | null>;
    userProfileLoader: DataLoader<string, Profile | null>;
  };
};

type UserWithRelations = User & {
  subscribedToUser?: User[];
  userSubscribedTo?: User[];
  profile?: Profile | null;
  posts?: Post[];
};

type ProfileWithRelations = Profile & {
  memberType?: MemberType | null;
  user?: User | null;
};

type PostWithRelations = Post & {
  author?: User | null;
};

async function batchSubscribedToUser(
  prisma: PrismaClient,
  keys: readonly string[],
): Promise<User[][]> {
  const subscribersOnAuthors = await prisma.subscribersOnAuthors.findMany({
    where: { subscriberId: { in: [...keys] } },
    include: { author: true },
  });

  const userToSubscribedToMap = new Map<string, User[]>();

  keys.forEach((key) => userToSubscribedToMap.set(key, []));

  subscribersOnAuthors.forEach(({ subscriberId, author }) => {
    const current = userToSubscribedToMap.get(subscriberId);
    if (current) {
      current.push(author);
    }
  });

  return keys.map((key) => userToSubscribedToMap.get(key) || []);
}

async function batchUserSubscribedTo(
  prisma: PrismaClient,
  keys: readonly string[],
): Promise<User[][]> {
  const subscribersOnAuthors = await prisma.subscribersOnAuthors.findMany({
    where: { authorId: { in: [...keys] } },
    include: { subscriber: true },
  });

  const userToSubscribersMap = new Map<string, User[]>();

  keys.forEach((key) => userToSubscribersMap.set(key, []));

  subscribersOnAuthors.forEach(({ authorId, subscriber }) => {
    const current = userToSubscribersMap.get(authorId);
    if (current) {
      current.push(subscriber);
    }
  });

  return keys.map((key) => userToSubscribersMap.get(key) || []);
}

async function batchUserPosts(
  prisma: PrismaClient,
  keys: readonly string[],
): Promise<Post[][]> {
  const posts = await prisma.post.findMany({
    where: { authorId: { in: [...keys] } },
  });

  const userToPostsMap = new Map<string, Post[]>();

  keys.forEach((key) => userToPostsMap.set(key, []));

  posts.forEach((post) => {
    const current = userToPostsMap.get(post.authorId);
    if (current) {
      current.push(post);
    }
  });

  return keys.map((key) => userToPostsMap.get(key) || []);
}

async function batchUserProfile(
  prisma: PrismaClient,
  keys: readonly string[],
): Promise<(Profile | null)[]> {
  const profiles = await prisma.profile.findMany({
    where: { userId: { in: [...keys] } },
  });

  const userToProfileMap = new Map<string, Profile | null>();

  keys.forEach((key) => userToProfileMap.set(key, null));

  profiles.forEach((profile) => {
    userToProfileMap.set(profile.userId, profile);
  });

  return keys.map((key) => userToProfileMap.get(key) || null);
}

async function batchProfileMemberType(
  prisma: PrismaClient,
  keys: readonly string[],
): Promise<(MemberType | null)[]> {
  const memberTypes = await prisma.memberType.findMany({
    where: { id: { in: [...keys] } },
  });

  const profileToMemberTypeMap = new Map<string, MemberType | null>();

  keys.forEach((key) => profileToMemberTypeMap.set(key, null));

  memberTypes.forEach((memberType) => {
    profileToMemberTypeMap.set(memberType.id, memberType);
  });

  return keys.map((key) => profileToMemberTypeMap.get(key) || null);
}

const plugin: FastifyPluginAsyncTypebox = async (fastify) => {
  const { prisma } = fastify;

  const MemberTypeIdEnum = new GraphQLEnumType({
    name: 'MemberTypeId',
    values: {
      BASIC: { value: 'BASIC' },
      BUSINESS: { value: 'BUSINESS' },
    },
  });

  const MemberTypeSchema = new GraphQLObjectType({
    name: 'MemberType',
    fields: {
      id: { type: new GraphQLNonNull(MemberTypeIdEnum) },
      discount: { type: new GraphQLNonNull(GraphQLFloat) },
      postsLimitPerMonth: { type: new GraphQLNonNull(GraphQLInt) },
    },
  });

  const UserType: GraphQLObjectType = new GraphQLObjectType({
    name: 'User',
    fields: () => ({
      id: { type: new GraphQLNonNull(UUIDType) },
      name: { type: new GraphQLNonNull(GraphQLString) },
      balance: { type: new GraphQLNonNull(GraphQLFloat) },
      profile: {
        type: ProfileType,
        resolve: async (parent: UserWithRelations, _args: unknown, context: Context) => {
          if (parent.profile !== undefined) return parent.profile;
          return context.loaders.userProfileLoader.load(parent.id);
        },
      },
      posts: {
        type: new GraphQLNonNull(new GraphQLList(new GraphQLNonNull(PostType))),
        resolve: async (parent: UserWithRelations, _args: unknown, context: Context) => {
          if (parent.posts) return parent.posts;
          return context.loaders.userPostsLoader.load(parent.id);
        },
      },
      userSubscribedTo: {
        type: new GraphQLNonNull(new GraphQLList(new GraphQLNonNull(UserType))),
        resolve: async (parent: UserWithRelations, _args: unknown, context: Context) => {
          if (parent.userSubscribedTo) {
            return parent.userSubscribedTo;
          }
          return context.loaders.subscribedToUserLoader.load(parent.id);
        },
      },
      subscribedToUser: {
        type: new GraphQLNonNull(new GraphQLList(new GraphQLNonNull(UserType))),
        resolve: async (parent: UserWithRelations, _args: unknown, context: Context) => {
          if (parent.subscribedToUser) {
            return parent.subscribedToUser;
          }
          return context.loaders.userSubscribedToLoader.load(parent.id);
        },
      },
    }),
  });

  const PostType: GraphQLObjectType = new GraphQLObjectType({
    name: 'Post',
    fields: () => ({
      id: { type: new GraphQLNonNull(UUIDType) },
      title: { type: new GraphQLNonNull(GraphQLString) },
      content: { type: new GraphQLNonNull(GraphQLString) },
      author: {
        type: UserType,
        resolve: async (parent: PostWithRelations, _args: unknown, context: Context) => {
          if (parent.author) return parent.author;
          if (parent.authorId) {
            return context.prisma.user.findUnique({ where: { id: parent.authorId } });
          }
          return null;
        },
      },
    }),
  });

  const ProfileType: GraphQLObjectType = new GraphQLObjectType({
    name: 'Profile',
    fields: () => ({
      id: { type: new GraphQLNonNull(UUIDType) },
      isMale: { type: new GraphQLNonNull(GraphQLBoolean) },
      yearOfBirth: { type: new GraphQLNonNull(GraphQLInt) },
      memberType: {
        type: MemberTypeSchema,
        resolve: async (
          parent: ProfileWithRelations,
          _args: unknown,
          context: Context,
        ) => {
          if (parent.memberType) return parent.memberType;
          if (parent.memberTypeId) {
            return context.loaders.profileMemberTypeLoader.load(parent.memberTypeId);
          }
          return null;
        },
      },
      user: {
        type: UserType,
        resolve: async (
          parent: ProfileWithRelations,
          _args: unknown,
          context: Context,
        ) => {
          if (parent.user) return parent.user;
          if (parent.userId) {
            return context.prisma.user.findUnique({ where: { id: parent.userId } });
          }
          return null;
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
      memberTypeId: { type: new GraphQLNonNull(MemberTypeIdEnum) },
      userId: { type: new GraphQLNonNull(UUIDType) },
    },
  });

  const ChangeProfileInput: GraphQLInputObjectType = new GraphQLInputObjectType({
    name: 'ChangeProfileInput',
    fields: {
      isMale: { type: GraphQLBoolean },
      yearOfBirth: { type: GraphQLInt },
      memberTypeId: { type: MemberTypeIdEnum },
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

  function shouldIncludeField(info: GraphQLResolveInfo, path: string[]): boolean {
    try {
      const parsedInfo = parseResolveInfo(info) as ResolveTree;
      if (!parsedInfo) return false;

      let current: ResolveTree = parsedInfo;

      for (const field of path) {
        if (!current.fieldsByTypeName) return false;

        for (const typeName of Object.keys(current.fieldsByTypeName)) {
          const typeFields = current.fieldsByTypeName[typeName] as Record<
            string,
            ResolveTree
          >;
          if (typeFields && field in typeFields) {
            current = typeFields[field];
            break;
          }
        }
      }

      return true;
    } catch {
      return false;
    }
  }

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
          const needUserSubscribedTo = shouldIncludeField(info, [
            'users',
            'userSubscribedTo',
          ]);
          const needSubscribedToUser = shouldIncludeField(info, [
            'users',
            'subscribedToUser',
          ]);
          const needPosts = shouldIncludeField(info, ['users', 'posts']);
          const needProfile = shouldIncludeField(info, ['users', 'profile']);
          const needMemberType = shouldIncludeField(info, [
            'users',
            'profile',
            'memberType',
          ]);

          const include: {
            userSubscribedTo?: boolean;
            subscribedToUser?: boolean;
            posts?: boolean;
            profile?:
              | boolean
              | {
                  include?: {
                    memberType?: boolean;
                  };
                };
          } = {};

          if (needUserSubscribedTo) {
            include.userSubscribedTo = true;
          }
          if (needSubscribedToUser) {
            include.subscribedToUser = true;
          }
          if (needPosts) {
            include.posts = true;
          }
          if (needProfile) {
            if (needMemberType) {
              include.profile = {
                include: {
                  memberType: true,
                },
              };
            } else {
              include.profile = true;
            }
          }

          const queryOptions: {
            include?: {
              userSubscribedTo?: boolean;
              subscribedToUser?: boolean;
              posts?: boolean;
              profile?:
                | boolean
                | {
                    include?: {
                      memberType?: boolean;
                    };
                  };
            };
          } = {};

          if (Object.keys(include).length > 0) {
            queryOptions.include = include;
          }

          const users = (await context.prisma.user.findMany(
            queryOptions,
          )) as UserWithRelations[];

          if (needUserSubscribedTo) {
            users.forEach((user) => {
              if (user.userSubscribedTo) {
                context.loaders.subscribedToUserLoader.prime(
                  user.id,
                  user.userSubscribedTo,
                );
              }
            });
          }

          if (needSubscribedToUser) {
            users.forEach((user) => {
              if (user.subscribedToUser) {
                context.loaders.userSubscribedToLoader.prime(
                  user.id,
                  user.subscribedToUser,
                );
              }
            });
          }

          if (needPosts) {
            users.forEach((user) => {
              if (user.posts) {
                context.loaders.userPostsLoader.prime(user.id, user.posts);
              }
            });
          }

          if (needProfile) {
            users.forEach((user) => {
              if (user.profile !== undefined) {
                context.loaders.userProfileLoader.prime(user.id, user.profile);

                if (needMemberType && user.profile) {
                  const profileWithRelations = user.profile as ProfileWithRelations;
                  if (profileWithRelations.memberType) {
                    context.loaders.profileMemberTypeLoader.prime(
                      profileWithRelations.memberTypeId,
                      profileWithRelations.memberType,
                    );
                  }
                }
              }
            });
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
          const needUserSubscribedTo = shouldIncludeField(info, [
            'user',
            'userSubscribedTo',
          ]);
          const needSubscribedToUser = shouldIncludeField(info, [
            'user',
            'subscribedToUser',
          ]);
          const needPosts = shouldIncludeField(info, ['user', 'posts']);
          const needProfile = shouldIncludeField(info, ['user', 'profile']);
          const needMemberType = shouldIncludeField(info, [
            'user',
            'profile',
            'memberType',
          ]);

          const include: {
            userSubscribedTo?: boolean;
            subscribedToUser?: boolean;
            posts?: boolean;
            profile?:
              | boolean
              | {
                  include?: {
                    memberType?: boolean;
                  };
                };
          } = {};

          if (needUserSubscribedTo) {
            include.userSubscribedTo = true;
          }
          if (needSubscribedToUser) {
            include.subscribedToUser = true;
          }
          if (needPosts) {
            include.posts = true;
          }
          if (needProfile) {
            if (needMemberType) {
              include.profile = {
                include: {
                  memberType: true,
                },
              };
            } else {
              include.profile = true;
            }
          }

          const queryOptions: {
            where: { id: string };
            include?: {
              userSubscribedTo?: boolean;
              subscribedToUser?: boolean;
              posts?: boolean;
              profile?:
                | boolean
                | {
                    include: {
                      memberType?: boolean;
                    };
                  };
            };
          } = {
            where: { id: args.id },
          };

          const user = (await context.prisma.user.findUnique(
            queryOptions,
          )) as UserWithRelations | null;

          if (user) {
            if (needUserSubscribedTo && user.userSubscribedTo) {
              context.loaders.subscribedToUserLoader.prime(
                user.id,
                user.userSubscribedTo,
              );
            }
            if (needSubscribedToUser && user.subscribedToUser) {
              context.loaders.userSubscribedToLoader.prime(
                user.id,
                user.subscribedToUser,
              );
            }
            if (needPosts && user.posts) {
              context.loaders.userPostsLoader.prime(user.id, user.posts);
            }
            if (needProfile && user.profile !== undefined) {
              context.loaders.userProfileLoader.prime(user.id, user.profile);

              if (needMemberType && user.profile) {
                const profileWithRelations = user.profile as ProfileWithRelations;
                if (profileWithRelations.memberType) {
                  context.loaders.profileMemberTypeLoader.prime(
                    profileWithRelations.memberTypeId,
                    profileWithRelations.memberType,
                  );
                }
              }
            }
          }

          return user;
        },
      },
      posts: {
        type: new GraphQLList(PostType),
        resolve: async (_parent: unknown, _args: unknown, context: Context) => {
          return context.prisma.post.findMany({ include: { author: true } }) as Promise<
            PostWithRelations[]
          >;
        },
      },
      post: {
        type: PostType,
        args: { id: { type: new GraphQLNonNull(UUIDType) } },
        resolve: async (_parent: unknown, args: { id: string }, context: Context) => {
          return context.prisma.post.findUnique({
            where: { id: args.id },
            include: { author: true },
          }) as Promise<PostWithRelations | null>;
        },
      },
      profiles: {
        type: new GraphQLList(ProfileType),
        resolve: async (_parent: unknown, _args: unknown, context: Context) => {
          return context.prisma.profile.findMany({
            include: { memberType: true, user: true },
          }) as Promise<ProfileWithRelations[]>;
        },
      },
      profile: {
        type: ProfileType,
        args: { id: { type: new GraphQLNonNull(UUIDType) } },
        resolve: async (_parent: unknown, args: { id: string }, context: Context) => {
          return context.prisma.profile.findUnique({
            where: { id: args.id },
            include: { memberType: true, user: true },
          }) as Promise<ProfileWithRelations | null>;
        },
      },
      memberTypes: {
        type: new GraphQLList(MemberTypeSchema),
        resolve: async (_parent: unknown, _args: unknown, context: Context) => {
          return context.prisma.memberType.findMany();
        },
      },
      memberType: {
        type: MemberTypeSchema,
        args: { id: { type: new GraphQLNonNull(MemberTypeIdEnum) } },
        resolve: async (_parent: unknown, args: { id: string }, context: Context) => {
          return context.prisma.memberType.findUnique({ where: { id: args.id } });
        },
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
      const subscribedToUserLoader = new DataLoader<string, User[]>((keys) =>
        batchSubscribedToUser(prisma, keys),
      );
      const userSubscribedToLoader = new DataLoader<string, User[]>((keys) =>
        batchUserSubscribedTo(prisma, keys),
      );
      const userPostsLoader = new DataLoader<string, Post[]>((keys) =>
        batchUserPosts(prisma, keys),
      );
      const profileMemberTypeLoader = new DataLoader<string, MemberType | null>((keys) =>
        batchProfileMemberType(prisma, keys),
      );
      const userProfileLoader = new DataLoader<string, Profile | null>((keys) =>
        batchUserProfile(prisma, keys),
      );

      const context: Context = {
        prisma,
        loaders: {
          subscribedToUserLoader,
          userSubscribedToLoader,
          userPostsLoader,
          profileMemberTypeLoader,
          userProfileLoader,
        },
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
