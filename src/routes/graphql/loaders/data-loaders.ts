import DataLoader from 'dataloader';
import { PrismaClient, User, Post, Profile, MemberType } from '@prisma/client';

export async function batchSubscribedToUser(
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

export async function batchUserSubscribedTo(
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

export async function batchUserPosts(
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

export async function batchUserProfile(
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

export async function batchProfileMemberType(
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

export function createLoaders(prisma: PrismaClient) {
  return {
    subscribedToUserLoader: new DataLoader<string, User[]>((keys) =>
      batchSubscribedToUser(prisma, keys),
    ),
    userSubscribedToLoader: new DataLoader<string, User[]>((keys) =>
      batchUserSubscribedTo(prisma, keys),
    ),
    userPostsLoader: new DataLoader<string, Post[]>((keys) =>
      batchUserPosts(prisma, keys),
    ),
    profileMemberTypeLoader: new DataLoader<string, MemberType | null>((keys) =>
      batchProfileMemberType(prisma, keys),
    ),
    userProfileLoader: new DataLoader<string, Profile | null>((keys) =>
      batchUserProfile(prisma, keys),
    ),
  };
}
