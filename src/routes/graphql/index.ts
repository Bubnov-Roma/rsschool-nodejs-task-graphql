import { FastifyPluginAsyncTypebox } from '@fastify/type-provider-typebox';
import { createGqlResponseSchema, gqlResponseSchema } from './schemas.js';
import { parse, validate, execute, DocumentNode } from 'graphql';
import { createGraphQLSchema } from './schemas.js';
import { createLoaders } from './loaders/data-loaders.js';
import { Context } from './types/common.js';
import depthLimit from 'graphql-depth-limit';

const plugin: FastifyPluginAsyncTypebox = async (fastify) => {
  const { prisma } = fastify;
  const schema = createGraphQLSchema();

  fastify.route({
    url: '/',
    method: 'POST',
    schema: {
      ...createGqlResponseSchema,
      response: {
        200: gqlResponseSchema,
      },
    },
    async handler(req) {
      const loaders = createLoaders(prisma);

      const context: Context = {
        prisma,
        loaders,
      };

      const source = String(req.body.query ?? '');
      let document: DocumentNode;

      try {
        document = parse(source);
      } catch (err) {
        return { errors: [err] };
      }

      const validationErrors = validate(schema, document, [depthLimit(5)]);

      if (validationErrors.length > 0) {
        return { errors: validationErrors };
      }

      const result = await execute({
        schema,
        document,
        variableValues: req.body.variables,
        contextValue: context,
      });

      return result;
    },
  });
};

export default plugin;
