import { GraphQLNonNull, GraphQLObjectType, GraphQLString } from 'graphql';
import { UUIDType } from '../types/uuid.js';
import { UserType } from './user.js';
import { PostWithRelations, Context } from './common.js';

export const PostType: GraphQLObjectType = new GraphQLObjectType({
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
