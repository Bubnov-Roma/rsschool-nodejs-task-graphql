import { GraphQLBoolean, GraphQLInt, GraphQLNonNull, GraphQLObjectType } from 'graphql';
import { UUIDType } from '../types/uuid.js';
import { MemberTypeSchema } from './member.js';
import { UserType } from './user.js';
import { ProfileWithRelations, Context } from './common.js';

export const ProfileType: GraphQLObjectType = new GraphQLObjectType({
  name: 'Profile',
  fields: () => ({
    id: { type: new GraphQLNonNull(UUIDType) },
    isMale: { type: new GraphQLNonNull(GraphQLBoolean) },
    yearOfBirth: { type: new GraphQLNonNull(GraphQLInt) },
    memberType: {
      type: MemberTypeSchema,
      resolve: async (parent: ProfileWithRelations, _args: unknown, context: Context) => {
        if (parent.memberType) return parent.memberType;
        if (parent.memberTypeId) {
          return context.loaders.profileMemberTypeLoader.load(parent.memberTypeId);
        }
        return null;
      },
    },
    user: {
      type: UserType,
      resolve: async (parent: ProfileWithRelations, _args: unknown, context: Context) => {
        if (parent.user) return parent.user;
        if (parent.userId) {
          return context.prisma.user.findUnique({ where: { id: parent.userId } });
        }
        return null;
      },
    },
  }),
});
