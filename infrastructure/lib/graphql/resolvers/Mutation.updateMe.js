import { util } from '@aws-appsync/utils';

/**
 * Updates the signed-in user (Cognito user pool identity). The name is stored only in the table,
 * the Cognito name attribute is a placeholder.
 */
export function request(ctx) {
  const userId = ctx.identity && ctx.identity.sub;

  if (!userId) {
    util.unauthorized();
  }

  const name = ctx.args.input.name.trim();

  if (name.length < 1 || name.length > 100) {
    util.error('name must be between 1 and 100 characters', 'ValidationError');
  }

  return {
    operation: 'UpdateItem',
    key: util.dynamodb.toMapValues({
      PK: `user#${userId}`,
      SK: `user#${userId}`,
    }),
    update: {
      expression: 'SET #name = :name',
      expressionNames: { '#name': 'name' },
      expressionValues: util.dynamodb.toMapValues({ ':name': name }),
    },
    condition: {
      expression: 'attribute_exists(PK)',
    },
  };
}

export function response(ctx) {
  if (ctx.error) {
    if (ctx.error.type === 'DynamoDB:ConditionalCheckFailedException') {
      util.error('User not found', 'NotFoundError');
    }

    util.error(ctx.error.message, ctx.error.type);
  }

  return {
    id: ctx.result.id,
    email: ctx.result.email,
    name: ctx.result.name,
    createdAt: ctx.result.createdAt,
  };
}
