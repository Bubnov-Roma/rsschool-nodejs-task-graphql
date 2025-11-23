import { GraphQLResolveInfo } from 'graphql';
import { Context, UserIncludeConfig, UserWithRelations } from '../types/common.js';
import { shouldIncludeField } from '../utils/field-inclusion.js';

export async function resolveUsers(
  _parent: unknown,
  _args: unknown,
  context: Context,
  info: GraphQLResolveInfo,
): Promise<UserWithRelations[]> {
  const needUserSubscribedTo = shouldIncludeField(info, ['users', 'userSubscribedTo']);
  const needSubscribedToUser = shouldIncludeField(info, ['users', 'subscribedToUser']);
  const needPosts = shouldIncludeField(info, ['users', 'posts']);
  const needProfile = shouldIncludeField(info, ['users', 'profile']);
  const needMemberType = shouldIncludeField(info, ['users', 'profile', 'memberType']);

  const include: Partial<UserIncludeConfig> = {};

  if (needUserSubscribedTo) {
    include.userSubscribedTo = { include: { author: true } };
  }
  if (needSubscribedToUser) {
    include.subscribedToUser = { include: { subscriber: true } };
  }
  if (needPosts) {
    include.posts = true;
  }
  if (needProfile) {
    include.profile = needMemberType ? { include: { memberType: true } } : true;
  }

  const queryOptions: { include?: Partial<UserIncludeConfig> } = {};
  if (Object.keys(include).length > 0) {
    queryOptions.include = include;
  }

  const users = (await context.prisma.user.findMany(queryOptions)) as UserWithRelations[];

  if (needUserSubscribedTo) {
    users.forEach((user) => {
      if (user.userSubscribedTo) {
        const authors = user.userSubscribedTo.map((rel) => rel.author);
        context.loaders.subscribedToUserLoader.prime(user.id, authors);
      }
    });
  }

  if (needSubscribedToUser) {
    users.forEach((user) => {
      if (user.subscribedToUser) {
        const subscribers = user.subscribedToUser.map((rel) => rel.subscriber);
        context.loaders.userSubscribedToLoader.prime(user.id, subscribers);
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
        if (needMemberType && user.profile && user.profile.memberType) {
          context.loaders.profileMemberTypeLoader.prime(
            user.profile.memberTypeId,
            user.profile.memberType,
          );
        }
      }
    });
  }

  return users;
}
