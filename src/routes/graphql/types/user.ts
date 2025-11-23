import {
  GraphQLFloat,
  GraphQLList,
  GraphQLNonNull,
  GraphQLObjectType,
  GraphQLString,
} from 'graphql';
import { UUIDType } from '../types/uuid.js';
import { ProfileType } from './profile.js';
import { PostType } from './post.js';
import { UserWithRelations, Context } from './common.js';

export const UserType: GraphQLObjectType = new GraphQLObjectType({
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
          return parent.userSubscribedTo.map((rel) => rel.author);
        }
        return context.loaders.subscribedToUserLoader.load(parent.id);
      },
    },
    subscribedToUser: {
      type: new GraphQLNonNull(new GraphQLList(new GraphQLNonNull(UserType))),
      resolve: async (parent: UserWithRelations, _args: unknown, context: Context) => {
        if (parent.subscribedToUser) {
          return parent.subscribedToUser.map((rel) => rel.subscriber);
        }
        return context.loaders.userSubscribedToLoader.load(parent.id);
      },
    },
  }),
});
