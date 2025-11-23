import { GraphQLList, GraphQLNonNull, GraphQLObjectType } from 'graphql';
import { UUIDType } from '../types/uuid.js';
import { UserType } from '../types/user.js';
import { ProfileType } from '../types/profile.js';
import { PostType } from '../types/post.js';
import { MemberTypeSchema, MemberTypeIdEnum } from '../types/member.js';
import { resolveUser } from './user.js';
import { resolveUsers } from './users.js';
import { Context, ProfileWithRelations, PostWithRelations } from '../types/common.js';

export const Query = new GraphQLObjectType({
  name: 'RootQueryType',
  fields: {
    users: {
      type: new GraphQLNonNull(new GraphQLList(new GraphQLNonNull(UserType))),
      resolve: resolveUsers,
    },
    user: {
      type: UserType,
      args: { id: { type: new GraphQLNonNull(UUIDType) } },
      resolve: resolveUser,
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
