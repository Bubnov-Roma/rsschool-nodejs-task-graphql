import { GraphQLResolveInfo } from 'graphql';
import { UserWithRelations, Context, UserIncludeConfig } from '../types/common.js';
import { shouldIncludeField } from '../utils/field-inclusion.js';

export async function resolveUser(
  _parent: unknown,
  args: { id: string },
  context: Context,
  info: GraphQLResolveInfo,
): Promise<UserWithRelations | null> {
  const needUserSubscribedTo = shouldIncludeField(info, ['user', 'userSubscribedTo']);
  const needSubscribedToUser = shouldIncludeField(info, ['user', 'subscribedToUser']);
  const needPosts = shouldIncludeField(info, ['user', 'posts']);
  const needProfile = shouldIncludeField(info, ['user', 'profile']);
  const needMemberType = shouldIncludeField(info, ['user', 'profile', 'memberType']);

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

  const queryOptions: { where: { id: string }; include?: Partial<UserIncludeConfig> } = {
    where: { id: args.id },
  };

  if (Object.keys(include).length > 0) {
    queryOptions.include = include;
  }

  const user = (await context.prisma.user.findUnique(
    queryOptions,
  )) as UserWithRelations | null;

  if (user) {
    if (needUserSubscribedTo && user.userSubscribedTo) {
      const authors = user.userSubscribedTo.map((rel) => rel.author);
      context.loaders.subscribedToUserLoader.prime(user.id, authors);
    }
    if (needSubscribedToUser && user.subscribedToUser) {
      const subscribers = user.subscribedToUser.map((rel) => rel.subscriber);
      context.loaders.userSubscribedToLoader.prime(user.id, subscribers);
    }
    if (needPosts && user.posts) {
      context.loaders.userPostsLoader.prime(user.id, user.posts);
    }
    if (needProfile && user.profile !== undefined) {
      context.loaders.userProfileLoader.prime(user.id, user.profile);
      if (needMemberType && user.profile && user.profile.memberType) {
        context.loaders.profileMemberTypeLoader.prime(
          user.profile.memberTypeId,
          user.profile.memberType,
        );
      }
    }
  }

  return user;
}
