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
  graphql,
} from 'graphql';
import { PrismaClient } from '@prisma/client';
import { UUIDType } from './types/uuid.js';
import { parseResolveInfo } from 'graphql-parse-resolve-info';
import DataLoader from 'dataloader';
import depthLimit from 'graphql-depth-limit';

type Context = {
  prisma: PrismaClient;
  loaders: {
    subscribedToLoader: DataLoader<string, unknown[]>;
    userSubscribedToLoader: DataLoader<string, unknown[]>;
  };
};

async function batchSubscribedTo(prisma: PrismaClient, keys: readonly string[]) {
  const relations = await prisma.subscribersOnAuthors.findMany({
    where: { subscriberId: { in: Array.from(keys) } },
    include: { author: true },
  });

  const map = new Map<string, unknown[]>();
  for (const key of keys) {
    map.set(key, []);
  }
  for (const relation of relations) {
    map.get(relation.subscriberId)!.push(relation.author);
  }
  return Array.from(keys).map((key) => map.get(key)!);
}

async function batchUserSubscribedTo(prisma: PrismaClient, keys: readonly string[]) {
  const relations = await prisma.subscribersOnAuthors.findMany({
    where: { authorId: { in: Array.from(keys) } },
    include: { subscriber: true },
  });

  const map = new Map<string, unknown[]>();
  for (const key of keys) {
    map.set(key, []);
  }
  for (const relation of relations) {
    map.get(relation.authorId)!.push(relation.subscriber);
  }
  return Array.from(keys).map((key) => map.get(key)!);
}

const plugin: FastifyPluginAsyncTypebox = async (fastify) => {
  const { prisma } = fastify;

  const MemberType = new GraphQLObjectType({
    name: 'Member',
    fields: {
      id: { type: new GraphQLNonNull(UUIDType) },
      discount: { type: new GraphQLNonNull(GraphQLFloat) },
      postsLimitPerMonth: { type: new GraphQLNonNull(GraphQLInt) },
    },
  });

  const UserType = new GraphQLObjectType({
    name: 'User',
    fields: () => ({
      id: { type: new GraphQLNonNull(UUIDType) },
      name: { type: new GraphQLNonNull(GraphQLString) },
      balance: { type: new GraphQLNonNull(GraphQLFloat) },
      profile: { type: ProfileType },
      posts: { type: new GraphQLNonNull(new GraphQLList(new GraphQLNonNull(PostType))) },
      subscribedToUser: {
        type: new GraphQLNonNull(new GraphQLList(new GraphQLNonNull(UserType))),
        resolve: async (parent, _args, context: Context, _info: GraphQLResolveInfo) => {
          if (parent.subscribedToUser) return parent.subscribedToUser;
          return context.loaders.subscribedToLoader.load(parent.id);
        },
      },
      userSubscribedTo: {
        type: new GraphQLNonNull(new GraphQLList(new GraphQLNonNull(UserType))),
        resolve: async (parent, _args, context: Context, _info: GraphQLResolveInfo) => {
          if (parent.subscribedToUser) return parent.subscribedToUser;
          return context.loaders.userSubscribedToLoader.load(parent.id);
        },
      },
    }),
  });

  const ProfileType = new GraphQLObjectType({
    name: 'Profile',
    fields: {
      id: { type: new GraphQLNonNull(UUIDType) },
      isMale: { type: new GraphQLNonNull(GraphQLBoolean) },
      yearOfBirth: { type: new GraphQLNonNull(GraphQLInt) },
      MemberType: { type: MemberType },
      user: { type: UserType },
    },
  });

  const PostType = new GraphQLObjectType({
    name: 'Post',
    fields: () => ({
      id: { type: new GraphQLNonNull(UUIDType) },
      title: { type: new GraphQLNonNull(GraphQLString) },
      content: { type: new GraphQLNonNull(GraphQLString) },
      author: { type: UserType },
    }),
  });

  const CreateUserInput = new GraphQLInputObjectType({
    name: 'CreateUserInput',
    fields: {
      name: { type: new GraphQLNonNull(GraphQLString) },
      balance: { type: new GraphQLNonNull(GraphQLFloat) },
    },
  });

  const ChangeUserInput = new GraphQLInputObjectType({
    name: 'ChangeUserInput',
    fields: {
      name: { type: GraphQLString },
      balance: { type: GraphQLFloat },
    },
  });

  const CreateProfileInput = new GraphQLInputObjectType({
    name: 'CreateProfileInput',
    fields: {
      isMale: { type: new GraphQLNonNull(GraphQLBoolean) },
      yearOfBirth: { type: new GraphQLNonNull(GraphQLInt) },
      memberTypeId: { type: new GraphQLNonNull(UUIDType) },
      userId: { type: new GraphQLNonNull(UUIDType) },
    },
  });

  const ChangeProfileInput = new GraphQLInputObjectType({
    name: 'ChangeProfileInput',
    fields: {
      isMale: { type: GraphQLBoolean },
      yearOfBirth: { type: GraphQLInt },
      memberTypeId: { type: UUIDType },
    },
  });

  const CreatePostInput = new GraphQLInputObjectType({
    name: 'CreatePostInput',
    fields: {
      title: { type: new GraphQLNonNull(GraphQLString) },
      content: { type: new GraphQLNonNull(GraphQLString) },
      authorId: { type: new GraphQLNonNull(UUIDType) },
    },
  });

  const ChangePostInput = new GraphQLInputObjectType({
    name: 'ChangePostInput',
    fields: {
      title: { type: GraphQLString },
      content: { type: GraphQLString },
    },
  });

  const Query = new GraphQLObjectType({
    name: 'RootQueryType',
    fields: {
      users: {
        type: new GraphQLNonNull(new GraphQLList(new GraphQLNonNull(UserType))),
        args: {},
        resolve: async (_parent, _args, context: Context, info: GraphQLResolveInfo) => {
          const parsed = parseResolveInfo(info);
          const fields = parsed?.fieldsByTypeName?.User || {};
          const needUserSubscribedTo = !!fields['userSubscribedTo'];
          const needSubscribedToUser = !!fields['subscribedToUser'];

          const include = {};
          if (needUserSubscribedTo) {
            Object.assign(include, {
              userSubscribedTo: true,
            });
          }
          if (needSubscribedToUser) {
            Object.assign(include, {
              subscribedToUser: true,
            });
          }

          const users = await prisma.user.findMany({
            include,
          });

          const subLoader = context.loaders.subscribedToLoader;
          const userSubLoader = context.loaders.userSubscribedToLoader;
          for (const user of users) {
            if (user.subscribedToUser) {
              subLoader.clear(user.id).prime(user.id, user.subscribedToUser);
            }
            if (user.userSubscribedTo) {
              userSubLoader.clear(user.id).prime(user.id, user.userSubscribedTo);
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
        resolve: async (_parent, args, context: Context, _info: GraphQLResolveInfo) => {
          return context.prisma.user.findUnique({
            where: { id: args.id },
          });
        },
      },
      posts: {
        type: new GraphQLList(PostType),
        resolve: async () => prisma.post.findMany({ include: { author: true } }),
      },
      post: {
        type: PostType,
        args: { id: { type: new GraphQLNonNull(UUIDType) } },
        resolve: async (_p, args) =>
          prisma.post.findUnique({ where: { id: args.id }, include: { author: true } }),
      },
      profiles: {
        type: new GraphQLList(ProfileType),
        resolve: async () =>
          prisma.profile.findMany({ include: { memberType: true, user: true } }),
      },
      profile: {
        type: ProfileType,
        args: { id: { type: new GraphQLNonNull(UUIDType) } },
        resolve: async (_parent, args) =>
          prisma.profile.findUnique({
            where: { id: args.id },
            include: { memberType: true, user: true },
          }),
      },
      memberTypes: {
        type: new GraphQLList(MemberType),
        resolve: async () => prisma.memberType.findMany(),
      },
      memberType: {
        type: MemberType,
        args: { id: { type: new GraphQLNonNull(UUIDType) } },
        resolve: async (_p, args) =>
          prisma.memberType.findUnique({ where: { id: args.id } }),
      },
    },
  });

  const Mutation = new GraphQLObjectType({
    name: 'Mutation',
    fields: {
      createUser: {
        type: new GraphQLNonNull(UserType),
        args: { dto: { type: new GraphQLNonNull(CreateUserInput) } },
        resolve: (_parent, { dto }) => prisma.user.create({ data: dto }),
      },
      changeUser: {
        type: new GraphQLNonNull(UserType),
        args: { dto: { type: new GraphQLNonNull(ChangeUserInput) } },
        resolve: (_parent, { id, dto }) =>
          prisma.user.update({ where: { id }, data: dto }),
      },
      deleteUser: {
        type: new GraphQLNonNull(GraphQLString),
        args: { id: { type: new GraphQLNonNull(UUIDType) } },
        resolve: async (_parent, { id }) => {
          await prisma.user.delete({ where: { id } });
          return 'OK';
        },
      },
      createProfile: {
        type: new GraphQLNonNull(ProfileType),
        args: { dto: { type: new GraphQLNonNull(CreateProfileInput) } },
        resolve: (__parent, { dto }) => prisma.profile.create({ data: dto }),
      },
      changeProfile: {
        type: new GraphQLNonNull(ProfileType),
        args: {
          id: { type: new GraphQLNonNull(UUIDType) },
          dto: { type: new GraphQLNonNull(ChangeProfileInput) },
        },
        resolve: (__parent, { id, dto }) =>
          prisma.profile.update({ where: { id }, data: dto }),
      },
      deleteProfile: {
        type: new GraphQLNonNull(GraphQLString),
        args: { id: { type: new GraphQLNonNull(UUIDType) } },
        resolve: async (__parent, { id }) => {
          await prisma.profile.delete({ where: { id } });
          return 'OK';
        },
      },
      createPost: {
        type: new GraphQLNonNull(PostType),
        args: { dto: { type: new GraphQLNonNull(CreatePostInput) } },
        resolve: (__parent, { dto }) => prisma.post.create({ data: dto }),
      },
      changePost: {
        type: new GraphQLNonNull(PostType),
        args: {
          id: { type: new GraphQLNonNull(UUIDType) },
          dto: { type: new GraphQLNonNull(ChangePostInput) },
        },
        resolve: (__parent, { id, dto }) =>
          prisma.post.update({ where: { id }, data: dto }),
      },
      deletePost: {
        type: new GraphQLNonNull(GraphQLString),
        args: { id: { type: new GraphQLNonNull(UUIDType) } },
        resolve: async (__parent, { id }) => {
          await prisma.post.delete({ where: { id } });
          return 'OK';
        },
      },
      subscribeTo: {
        type: new GraphQLNonNull(GraphQLString),
        args: {
          userId: { type: new GraphQLNonNull(UUIDType) },
          authorId: { type: new GraphQLNonNull(UUIDType) },
        },
        resolve: async (__parent, { userId, authorId }) => {
          await prisma.subscribersOnAuthors.create({
            data: { subscriberId: userId, authorId },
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
        resolve: async (__parent, { userId, authorId }) => {
          await prisma.subscribersOnAuthors.delete({
            where: { subscriberId_authorId: { subscriberId: userId, authorId } },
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
      const subscribedToLoader = new DataLoader<string, unknown[]>((keys) =>
        batchSubscribedTo(prisma, keys),
      );
      const userSubscribedToLoader = new DataLoader<string, unknown[]>((keys) =>
        batchUserSubscribedTo(prisma, keys),
      );

      const context: Context = {
        prisma,
        loaders: { subscribedToLoader, userSubscribedToLoader },
      };

      const result = await graphql({
        schema,
        source: req.body.query,
        variableValues: req.body.variables,
        contextValue: context,
        validationRules: [depthLimit(5)],
      });
      return result;
    },
  });
};

export default plugin;
