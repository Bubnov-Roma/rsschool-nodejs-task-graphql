import {
  PrismaClient,
  User,
  Profile,
  Post,
  MemberType,
  SubscribersOnAuthors,
} from '@prisma/client';
import DataLoader from 'dataloader';

export type UserWithRelations = User & {
  subscribedToUser?: (SubscribersOnAuthors & { subscriber: User })[];
  userSubscribedTo?: (SubscribersOnAuthors & { author: User })[];
  profile?: (Profile & { memberType?: MemberType }) | null;
  posts?: Post[];
};

export type ProfileWithRelations = Profile & {
  memberType?: MemberType | null;
  user?: User | null;
};

export type PostWithRelations = Post & {
  author?: User | null;
};

export type UserIncludeConfig = {
  userSubscribedTo?: {
    include: {
      author: boolean;
    };
  };
  subscribedToUser?: {
    include: {
      subscriber: boolean;
    };
  };
  posts?: boolean;
  profile?:
    | boolean
    | {
        include: {
          memberType: boolean;
        };
      };
};

export type Loaders = {
  subscribedToUserLoader: DataLoader<string, User[]>;
  userSubscribedToLoader: DataLoader<string, User[]>;
  userPostsLoader: DataLoader<string, Post[]>;
  profileMemberTypeLoader: DataLoader<string, MemberType | null>;
  userProfileLoader: DataLoader<string, Profile | null>;
};

export type Context = {
  prisma: PrismaClient;
  loaders: Loaders;
};

export type CreateUserInput = {
  name: string;
  balance: number;
};

export type ChangeUserInput = Partial<CreateUserInput>;

export type CreateProfileInput = {
  isMale: boolean;
  yearOfBirth: number;
  memberTypeId: string;
  userId: string;
};

export type ChangeProfileInput = Partial<Omit<CreateProfileInput, 'userId'>>;

export type CreatePostInput = {
  title: string;
  content: string;
  authorId: string;
};

export type ChangePostInput = Partial<Omit<CreatePostInput, 'authorId'>>;

export type SubscribeInput = {
  userId: string;
  authorId: string;
};
