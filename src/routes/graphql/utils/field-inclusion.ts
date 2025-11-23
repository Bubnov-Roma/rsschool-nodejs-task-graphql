import { GraphQLResolveInfo } from 'graphql';
import { parseResolveInfo, ResolveTree } from 'graphql-parse-resolve-info';

export function shouldIncludeField(info: GraphQLResolveInfo, path: string[]): boolean {
  try {
    const parsedInfo = parseResolveInfo(info) as ResolveTree;
    if (!parsedInfo) return false;

    let current: ResolveTree | undefined = parsedInfo;

    for (const field of path) {
      if (!current.fieldsByTypeName) return false;

      const typeFields = Object.values(current.fieldsByTypeName).find(
        (fields) => field in fields,
      ) as Record<string, ResolveTree> | undefined;

      if (!typeFields || !(field in typeFields)) {
        return false;
      }

      current = typeFields[field];
    }

    return true;
  } catch {
    return false;
  }
}
