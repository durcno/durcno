import {
  array,
  bigint,
  boolean,
  date,
  enumtype,
  fk,
  integer,
  jsonb,
  many,
  notNull,
  now,
  one,
  pk,
  relations,
  table,
  text,
  timestamptz,
  tsvector,
  unique,
  uuid,
  varchar,
} from "durcno";

export { Migrations } from "durcno";

// Comprehensive test enums and tables of a practical scenario

export const UserTypeEnum = enumtype("public", "userType", ["admin", "user"]);
export const StatusEnum = enumtype("public", "status", [
  "active",
  "inactive",
  "pending",
]);
export const RoleEnum = enumtype("public", "role", [
  "admin",
  "user",
  "moderator",
]);

export const Users = table("public", "users", {
  id: pk(),
  // String types
  username: varchar({ length: 50, unique, notNull }),
  email: varchar({ length: 100 }),
  bio: text({}),
  description: text({}),
  meta: jsonb({}),

  // Numeric types
  age: integer({}),
  score: integer({ notNull }).default(0),
  points: bigint({}),
  balance: bigint({ notNull }).default(0n),

  // Boolean type
  isActive: boolean({ notNull }).default(false),
  isVerified: boolean({}),

  // Date/Time types
  birthDate: date({}),
  createdAt: timestamptz({ notNull }).default(now()),
  updatedAt: timestamptz({}),
  lastLogin: timestamptz({}),

  // Enum types
  status: StatusEnum.enumed({ notNull }),
  role: RoleEnum.enumed({ notNull }),
  type: UserTypeEnum.enumed({ notNull }),
});

export const UsersRelations = relations(Users, () => ({
  posts: many(Posts, Posts.userId),
  comments: many(Comments, Comments.userId),
  profile: one(UserProfiles, UserProfiles.userId),
}));

// User profiles for one-to-one relationship testing
export const UserProfiles = table("public", "userProfiles", {
  id: pk(),
  userId: bigint({ unique, notNull })
    .references(() => Users.id)
    .onDeleteCascade(),
  bio: varchar({ length: 500 }),
  avatarUrl: varchar({ length: 200 }),
  website: varchar({ length: 200 }),
  createdAt: timestamptz({ notNull }).default(now()),
});

export const UserProfilesRelations = relations(UserProfiles, () => ({
  user: fk(UserProfiles.userId, Users),
}));

// Posts table with foreign key relationships
export const Posts = table("public", "posts", {
  id: pk(),
  userId: bigint({ notNull })
    .references(() => Users.id)
    .onDeleteCascade(),
  title: varchar({ length: 200 }),
  content: varchar({ length: 1000 }),
  slug: varchar({ length: 250, unique }),
  isPublished: boolean({ notNull }).default(false),
  publishedAt: timestamptz({}),
  createdAt: timestamptz({ notNull }).default(now()),
  viewCount: integer({ notNull }).default(0),
  likeCount: bigint({ notNull }).default(0n),
});

export const PostsRelations = relations(Posts, () => ({
  author: fk(Posts.userId, Users),
  comments: many(Comments, Comments.postId),
}));

// Comments table with multiple foreign keys
export const Comments = table(
  "public",
  "comments",
  {
    id: pk(),
    postId: bigint({ notNull })
      .references(() => Posts.id)
      .onDeleteCascade(),
    userId: bigint({ notNull })
      .references(() => Users.id)
      .onDeleteCascade(),
    parentId: bigint({}), // Self-reference for nested comments
    body: varchar({ length: 500 }),
    isEdited: boolean({ notNull }).default(false),
    createdAt: timestamptz({ notNull }).default(now()),
    editedAt: timestamptz({}),
  },
  {
    foreignKeys: (t, foreignKey) => [
      foreignKey(t.parentId).references(t.id).onDelete("SET NULL"),
    ],
  },
);

export const CommentsRelations = relations(Comments, () => ({
  post: fk(Comments.postId, Posts),
  author: fk(Comments.userId, Users),
}));

// Products table for testing various constraints
export const Products = table("public", "products", {
  id: pk(),
  sku: varchar({ length: 50, unique, notNull }),
  name: varchar({ length: 200, notNull }),
  description: text({}),
  price: bigint({ notNull }),
  inStock: boolean({ notNull }).default(true),
  categoryId: integer({}),
  createdDate: date({ notNull }),
  lastUpdated: timestamptz({ notNull }).default(now()),
});

// Categories table for testing fk relations
export const Categories = table("public", "categories", {
  id: pk(),
  name: varchar({ length: 100, notNull }),
  description: text({}),
});

// Articles table with both nullable and non-null FK columns for fk relation testing
export const Articles = table("public", "articles", {
  id: pk(),
  title: varchar({ length: 200, notNull }),
  // Non-null FK - author is required
  authorId: bigint({ notNull }).references(() => Users.id),
  // Nullable FK - category is optional
  categoryId: bigint({}).references(() => Categories.id),
  content: text({}),
  createdAt: timestamptz({ notNull }).default(now()),
});

export const ArticlesRelations = relations(Articles, () => ({
  // fk relation with notNull FK column - result should be non-nullable
  author: fk(Articles.authorId, Users),
  // fk relation with nullable FK column - result should be nullable
  category: fk(Articles.categoryId, Categories),
}));

// Documents table for testing array columns in bulk updates
export const Documents = table("public", "documents", {
  id: pk(),
  title: varchar({ length: 100 }),
  tags: varchar({ length: 50, dimension: array() }),
  stamps: timestamptz({ dimension: array() }),
});

// Documents table for full-text search testing
export const SearchDocuments = table("public", "searchDocuments", {
  id: pk(),
  body: text({ notNull }),
  search: tsvector({ notNull }),
});

// AuditLogs table for testing insertFn and updateFn
export const AuditLogs = table("public", "auditLogs", {
  id: pk(),
  action: varchar({ length: 100, notNull }),
  message: text({}),
  // insertFn: auto-generate createdAt on insert
  createdAt: timestamptz({ notNull }).$insertFn(() => new Date()),
  // updateFn: auto-generate modifiedAt on every update
  modifiedAt: timestamptz({ notNull }).$updateFn(() => new Date()),
  // insertFn on a `unique` column: the constraint is what makes a repeated
  // per-batch value observable, so a batch insert of this table fails outright
  // if the value function is resolved once per query instead of once per row.
  publicId: uuid({ unique }).$insertFn(() => crypto.randomUUID()),
});
