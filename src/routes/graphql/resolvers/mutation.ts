import { GraphQLNonNull, GraphQLObjectType, GraphQLString } from 'graphql';
import { UUIDType } from '../types/uuid.js';
import { UserType } from '../types/user.js';
import { ProfileType } from '../types/profile.js';
import { PostType } from '../types/post.js';
import { CreateUserInput, ChangeUserInput } from '../inputs/user-inputs.js';
import { CreateProfileInput, ChangeProfileInput } from '../inputs/profile-inputs.js';
import { CreatePostInput, ChangePostInput } from '../inputs/post-inputs.js';
import {
  Context,
  CreateUserInput as CreateUserInputType,
  ChangeUserInput as ChangeUserInputType,
  CreateProfileInput as CreateProfileInputType,
  ChangeProfileInput as ChangeProfileInputType,
  CreatePostInput as CreatePostInputType,
  ChangePostInput as ChangePostInputType,
  SubscribeInput,
} from '../types/common.js';

export const Mutation = new GraphQLObjectType({
  name: 'Mutation',
  fields: {
    createUser: {
      type: new GraphQLNonNull(UserType),
      args: { dto: { type: new GraphQLNonNull(CreateUserInput) } },
      resolve: async (
        _parent: unknown,
        args: { dto: CreateUserInputType },
        context: Context,
      ) => {
        return context.prisma.user.create({ data: args.dto });
      },
    },
    changeUser: {
      type: new GraphQLNonNull(UserType),
      args: {
        id: { type: new GraphQLNonNull(UUIDType) },
        dto: { type: new GraphQLNonNull(ChangeUserInput) },
      },
      resolve: async (
        _parent: unknown,
        args: { id: string; dto: ChangeUserInputType },
        context: Context,
      ) => {
        return context.prisma.user.update({
          where: { id: args.id },
          data: args.dto,
        });
      },
    },
    deleteUser: {
      type: new GraphQLNonNull(GraphQLString),
      args: { id: { type: new GraphQLNonNull(UUIDType) } },
      resolve: async (_parent: unknown, args: { id: string }, context: Context) => {
        await context.prisma.user.delete({ where: { id: args.id } });
        return 'OK';
      },
    },
    createProfile: {
      type: new GraphQLNonNull(ProfileType),
      args: { dto: { type: new GraphQLNonNull(CreateProfileInput) } },
      resolve: async (
        _parent: unknown,
        args: { dto: CreateProfileInputType },
        context: Context,
      ) => {
        return context.prisma.profile.create({ data: args.dto });
      },
    },
    changeProfile: {
      type: new GraphQLNonNull(ProfileType),
      args: {
        id: { type: new GraphQLNonNull(UUIDType) },
        dto: { type: new GraphQLNonNull(ChangeProfileInput) },
      },
      resolve: async (
        _parent: unknown,
        args: { id: string; dto: ChangeProfileInputType },
        context: Context,
      ) => {
        return context.prisma.profile.update({
          where: { id: args.id },
          data: args.dto,
        });
      },
    },
    deleteProfile: {
      type: new GraphQLNonNull(GraphQLString),
      args: { id: { type: new GraphQLNonNull(UUIDType) } },
      resolve: async (_parent: unknown, args: { id: string }, context: Context) => {
        await context.prisma.profile.delete({ where: { id: args.id } });
        return 'OK';
      },
    },
    createPost: {
      type: new GraphQLNonNull(PostType),
      args: { dto: { type: new GraphQLNonNull(CreatePostInput) } },
      resolve: async (
        _parent: unknown,
        args: { dto: CreatePostInputType },
        context: Context,
      ) => {
        return context.prisma.post.create({ data: args.dto });
      },
    },
    changePost: {
      type: new GraphQLNonNull(PostType),
      args: {
        id: { type: new GraphQLNonNull(UUIDType) },
        dto: { type: new GraphQLNonNull(ChangePostInput) },
      },
      resolve: async (
        _parent: unknown,
        args: { id: string; dto: ChangePostInputType },
        context: Context,
      ) => {
        return context.prisma.post.update({
          where: { id: args.id },
          data: args.dto,
        });
      },
    },
    deletePost: {
      type: new GraphQLNonNull(GraphQLString),
      args: { id: { type: new GraphQLNonNull(UUIDType) } },
      resolve: async (_parent: unknown, args: { id: string }, context: Context) => {
        await context.prisma.post.delete({ where: { id: args.id } });
        return 'OK';
      },
    },
    subscribeTo: {
      type: new GraphQLNonNull(GraphQLString),
      args: {
        userId: { type: new GraphQLNonNull(UUIDType) },
        authorId: { type: new GraphQLNonNull(UUIDType) },
      },
      resolve: async (_parent: unknown, args: SubscribeInput, context: Context) => {
        await context.prisma.subscribersOnAuthors.create({
          data: {
            subscriberId: args.userId,
            authorId: args.authorId,
          },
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
      resolve: async (_parent: unknown, args: SubscribeInput, context: Context) => {
        await context.prisma.subscribersOnAuthors.delete({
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
