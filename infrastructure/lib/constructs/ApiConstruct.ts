import * as cdk from 'aws-cdk-lib';
import { CfnElement, Stack, Validations } from 'aws-cdk-lib';
import * as appsync from 'aws-cdk-lib/aws-appsync';
import * as cognito from 'aws-cdk-lib/aws-cognito';
import * as dynamodb from 'aws-cdk-lib/aws-dynamodb';
import * as iam from 'aws-cdk-lib/aws-iam';
import * as lambda from 'aws-cdk-lib/aws-lambda';
import * as lambdaNodejs from 'aws-cdk-lib/aws-lambda-nodejs';
import * as logs from 'aws-cdk-lib/aws-logs';
import * as path from 'path';
import { Construct } from 'constructs';
import { getSuffix } from '../utils';
import { tableIndexesNagFindingId } from './DatabaseConstruct';

export interface ApiConstructProps {
  userPool: cognito.UserPool;
  table: dynamodb.Table;
}

export class ApiConstruct extends Construct {
  public readonly api: appsync.GraphqlApi;

  constructor(scope: Construct, id: string, props: ApiConstructProps) {
    super(scope, id);

    this.api = new appsync.GraphqlApi(this, 'HBApi', {
      name: `HBApi-${getSuffix(this)}`,
      definition: appsync.Definition.fromSchema(appsync.SchemaFile.fromAsset('lib/graphql/schema.graphql')),
      authorizationConfig: {
        defaultAuthorization: {
          authorizationType: appsync.AuthorizationType.USER_POOL,
          userPoolConfig: {
            userPool: props.userPool,
          },
        },
        additionalAuthorizationModes: [
          {
            authorizationType: appsync.AuthorizationType.API_KEY,
            apiKeyConfig: {
              expires: cdk.Expiration.after(cdk.Duration.days(365)),
            },
          },
        ],
      },
      logConfig: {
        fieldLogLevel: appsync.FieldLogLevel.ERROR,
        retention: logs.RetentionDays.TWO_WEEKS,
      },
      xrayEnabled: false,
      environmentVariables: {
        TABLE_NAME: props.table.tableName,
      },
    });

    const tableDataSource = this.api.addDynamoDbDataSource('HBTableDataSource', props.table);

    Validations.of(tableDataSource).acknowledge({
      id: tableIndexesNagFindingId(props.table),
      reason:
        'Added by the DynamoDB data source grant for the indexes of this table only (resolvers query GSI1, GSI2).',
    });

    const apiLogsRole = this.api.node.tryFindChild('ApiLogsRole');

    if (apiLogsRole) {
      Validations.of(apiLogsRole).acknowledge({
        id: 'AwsSolutions-IAM4[Policy::arn:<AWS::Partition>:iam::aws:policy/service-role/AWSAppSyncPushToCloudWatchLogs]',
        reason: 'AWS managed policy that only allows AppSync to write its logs to CloudWatch.',
      });
    }

    // CDK's singleton Lambda that sets the retention of the AppSync log group (logConfig.retention)
    const logRetention = Stack.of(this).node.tryFindChild('LogRetentionaae0aa3c5b4d4f87b02d85b201efdd8a');

    if (logRetention) {
      Validations.of(logRetention).acknowledge({
        id: 'AwsSolutions-IAM4[Policy::arn:<AWS::Partition>:iam::aws:policy/service-role/AWSLambdaBasicExecutionRole]',
        reason: 'CDK-managed log retention function, uses the AWS managed policy for writing its own logs.',
      });
      Validations.of(logRetention).acknowledge({
        id: 'AwsSolutions-IAM5[Resource::*]',
        reason: 'CDK-managed log retention function needs to put retention policies on log groups.',
      });
    }

    tableDataSource.createResolver('MutationCreateGuestEventResolver', {
      typeName: 'Mutation',
      fieldName: 'createGuestEvent',
      code: appsync.Code.fromAsset('lib/graphql/resolvers/Mutation.createGuestEvent.js'),
      runtime: appsync.FunctionRuntime.JS_1_0_0,
    });

    const getCurrentUserFunction = new appsync.AppsyncFunction(this, 'GetCurrentUserFunction', {
      name: 'getCurrentUser',
      api: this.api,
      dataSource: tableDataSource,
      code: appsync.Code.fromAsset('lib/graphql/resolvers/functions/getCurrentUser.js'),
      runtime: appsync.FunctionRuntime.JS_1_0_0,
    });

    const resolveInvitedUsersFunction = this.createResolveInvitedUsersFunction(props);

    const createEventFunction = new appsync.AppsyncFunction(this, 'CreateEventFunction', {
      name: 'createEvent',
      api: this.api,
      dataSource: tableDataSource,
      code: appsync.Code.fromAsset('lib/graphql/resolvers/functions/createEvent.js'),
      runtime: appsync.FunctionRuntime.JS_1_0_0,
    });

    new appsync.Resolver(this, 'MutationCreateEventResolver', {
      api: this.api,
      typeName: 'Mutation',
      fieldName: 'createEvent',
      code: appsync.Code.fromAsset('lib/graphql/resolvers/Mutation.createEvent.js'),
      runtime: appsync.FunctionRuntime.JS_1_0_0,
      pipelineConfig: [getCurrentUserFunction, resolveInvitedUsersFunction, createEventFunction],
    });

    new appsync.Resolver(this, 'QueryMeResolver', {
      api: this.api,
      typeName: 'Query',
      fieldName: 'me',
      code: appsync.Code.fromAsset('lib/graphql/resolvers/Query.me.js'),
      runtime: appsync.FunctionRuntime.JS_1_0_0,
      pipelineConfig: [getCurrentUserFunction],
    });

    tableDataSource.createResolver('MutationUpdateMeResolver', {
      typeName: 'Mutation',
      fieldName: 'updateMe',
      code: appsync.Code.fromAsset('lib/graphql/resolvers/Mutation.updateMe.js'),
      runtime: appsync.FunctionRuntime.JS_1_0_0,
    });

    const queryUserEventPlayersFunction = new appsync.AppsyncFunction(this, 'QueryUserEventPlayersFunction', {
      name: 'queryUserEventPlayers',
      api: this.api,
      dataSource: tableDataSource,
      code: appsync.Code.fromAsset('lib/graphql/resolvers/functions/queryUserEventPlayers.js'),
      runtime: appsync.FunctionRuntime.JS_1_0_0,
    });

    const batchGetEventsFunction = new appsync.AppsyncFunction(this, 'BatchGetEventsFunction', {
      name: 'batchGetEvents',
      api: this.api,
      dataSource: tableDataSource,
      code: appsync.Code.fromAsset('lib/graphql/resolvers/functions/batchGetEvents.js'),
      runtime: appsync.FunctionRuntime.JS_1_0_0,
    });

    new appsync.Resolver(this, 'UserEventsResolver', {
      api: this.api,
      typeName: 'User',
      fieldName: 'events',
      code: appsync.Code.fromAsset('lib/graphql/resolvers/User.events.js'),
      runtime: appsync.FunctionRuntime.JS_1_0_0,
      pipelineConfig: [queryUserEventPlayersFunction, batchGetEventsFunction],
    });

    tableDataSource.createResolver('QueryEventResolver', {
      typeName: 'Query',
      fieldName: 'event',
      code: appsync.Code.fromAsset('lib/graphql/resolvers/Query.event.js'),
      runtime: appsync.FunctionRuntime.JS_1_0_0,
    });

    tableDataSource.createResolver('QueryEventsResolver', {
      typeName: 'Query',
      fieldName: 'events',
      code: appsync.Code.fromAsset('lib/graphql/resolvers/Query.events.js'),
      runtime: appsync.FunctionRuntime.JS_1_0_0,
    });

    const queryEventPlayersFunction = new appsync.AppsyncFunction(this, 'QueryEventPlayersFunction', {
      name: 'queryEventPlayers',
      api: this.api,
      dataSource: tableDataSource,
      code: appsync.Code.fromAsset('lib/graphql/resolvers/functions/queryEventPlayers.js'),
      runtime: appsync.FunctionRuntime.JS_1_0_0,
    });

    const batchGetPlayerUsersFunction = new appsync.AppsyncFunction(this, 'BatchGetPlayerUsersFunction', {
      name: 'batchGetPlayerUsers',
      api: this.api,
      dataSource: tableDataSource,
      code: appsync.Code.fromAsset('lib/graphql/resolvers/functions/batchGetPlayerUsers.js'),
      runtime: appsync.FunctionRuntime.JS_1_0_0,
    });

    // createResolver() keeps the logical ID, a new one would conflict with the existing resolver of the field
    this.api.createResolver('EventPlayersResolver', {
      typeName: 'Event',
      fieldName: 'players',
      code: appsync.Code.fromAsset('lib/graphql/resolvers/Event.players.js'),
      runtime: appsync.FunctionRuntime.JS_1_0_0,
      pipelineConfig: [queryEventPlayersFunction, batchGetPlayerUsersFunction],
    });
  }

  /**
   * Pipeline function that finds or creates the invited users. A Lambda, because JS resolvers cannot call Cognito.
   */
  private createResolveInvitedUsersFunction(props: ApiConstructProps): appsync.AppsyncFunction {
    const resolveInvitedUsersLambda = new lambdaNodejs.NodejsFunction(this, 'ResolveInvitedUsersLambda', {
      functionName: `HBResolveInvitedUsers-${getSuffix(this)}`,
      runtime: lambda.Runtime.NODEJS_26_X,
      architecture: lambda.Architecture.ARM_64,
      memorySize: 256,
      timeout: cdk.Duration.seconds(20),
      entry: path.join(__dirname, '../../src/resolveInvitedUsers.ts'),
      handler: 'handler',
      environment: {
        TABLE_NAME: props.table.tableName,
        USER_POOL_ID: props.userPool.userPoolId,
      },
      logGroup: new logs.LogGroup(this, 'ResolveInvitedUsersLogGroup', {
        logGroupName: `hb/lambda/HBResolveInvitedUsers-${getSuffix(this)}`,
        retention: logs.RetentionDays.TWO_WEEKS,
        removalPolicy: cdk.RemovalPolicy.DESTROY,
      }),
    });

    resolveInvitedUsersLambda.addToRolePolicy(
      new iam.PolicyStatement({
        actions: ['dynamodb:Query'],
        resources: [`${props.table.tableArn}/index/GSI1`],
      })
    );
    resolveInvitedUsersLambda.addToRolePolicy(
      new iam.PolicyStatement({
        actions: ['dynamodb:PutItem'],
        resources: [props.table.tableArn],
      })
    );
    resolveInvitedUsersLambda.addToRolePolicy(
      new iam.PolicyStatement({
        actions: ['cognito-idp:AdminCreateUser', 'cognito-idp:AdminGetUser'],
        resources: [props.userPool.userPoolArn],
      })
    );

    const dataSource = this.api.addLambdaDataSource('HBResolveInvitedUsersDataSource', resolveInvitedUsersLambda);

    const functionLogicalId = Stack.of(this).getLogicalId(resolveInvitedUsersLambda.node.defaultChild as CfnElement);
    Validations.of(dataSource).acknowledge({
      id: `AwsSolutions-IAM5[Resource::<${functionLogicalId}.Arn>:*]`,
      reason: 'Added by the Lambda data source grant: invokes this one function, also its versions and aliases.',
    });
    Validations.of(resolveInvitedUsersLambda).acknowledge({
      id: 'AwsSolutions-IAM4[Policy::arn:<AWS::Partition>:iam::aws:policy/service-role/AWSLambdaBasicExecutionRole]',
      reason: 'AWS managed policy that only allows writing the function logs to CloudWatch.',
    });

    return new appsync.AppsyncFunction(this, 'ResolveInvitedUsersFunction', {
      name: 'resolveInvitedUsers',
      api: this.api,
      dataSource,
      code: appsync.Code.fromAsset('lib/graphql/resolvers/functions/resolveInvitedUsers.js'),
      runtime: appsync.FunctionRuntime.JS_1_0_0,
    });
  }
}
