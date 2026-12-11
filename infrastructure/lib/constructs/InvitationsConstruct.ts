import * as cdk from 'aws-cdk-lib';
import { CfnElement, Stack, Validations } from 'aws-cdk-lib';
import * as appsync from 'aws-cdk-lib/aws-appsync';
import * as dynamodb from 'aws-cdk-lib/aws-dynamodb';
import * as iam from 'aws-cdk-lib/aws-iam';
import * as lambda from 'aws-cdk-lib/aws-lambda';
import * as lambdaNodejs from 'aws-cdk-lib/aws-lambda-nodejs';
import * as logs from 'aws-cdk-lib/aws-logs';
import * as path from 'path';
import { Construct } from 'constructs';
import { getSuffix } from '../utils';

export interface InvitationsConstructProps {
  api: appsync.GraphqlApi;
  table: dynamodb.Table;
}

/**
 * Mutation.acceptInvitation and Mutation.declineInvitation. A Lambda instead of a JS resolver, because checking
 * the token needs its SHA-256 hash, and the AppSync JS runtime has no hashing functions.
 */
export class InvitationsConstruct extends Construct {
  public readonly invitationResponseLambda: lambdaNodejs.NodejsFunction;

  constructor(scope: Construct, id: string, props: InvitationsConstructProps) {
    super(scope, id);

    this.invitationResponseLambda = new lambdaNodejs.NodejsFunction(this, 'HBInvitationResponseLambda', {
      functionName: `HBInvitationResponse-${getSuffix(this)}`,
      runtime: lambda.Runtime.NODEJS_26_X,
      architecture: lambda.Architecture.ARM_64,
      memorySize: 256,
      timeout: cdk.Duration.seconds(10),
      entry: path.join(__dirname, '../../src/invitationResponse.ts'),
      handler: 'handler',
      environment: {
        TABLE_NAME: props.table.tableName,
      },
      logGroup: new logs.LogGroup(this, 'HBInvitationResponseLogGroup', {
        logGroupName: `hb/lambda/HBInvitationResponse-${getSuffix(this)}`,
        retention: logs.RetentionDays.TWO_WEEKS,
        removalPolicy: cdk.RemovalPolicy.DESTROY,
      }),
    });

    // Reads the event partition and updates the invite item. Only these two actions, only on the table itself.
    this.invitationResponseLambda.addToRolePolicy(
      new iam.PolicyStatement({
        actions: ['dynamodb:Query', 'dynamodb:UpdateItem'],
        resources: [props.table.tableArn],
      })
    );

    const dataSource = props.api.addLambdaDataSource('HBInvitationResponseDataSource', this.invitationResponseLambda);

    // Direct Lambda resolvers (no code): the Lambda gets the AppSync event and its result is the field value
    dataSource.createResolver('MutationAcceptInvitationResolver', {
      typeName: 'Mutation',
      fieldName: 'acceptInvitation',
    });

    dataSource.createResolver('MutationDeclineInvitationResolver', {
      typeName: 'Mutation',
      fieldName: 'declineInvitation',
    });

    const functionLogicalId = Stack.of(this).getLogicalId(
      this.invitationResponseLambda.node.defaultChild as CfnElement
    );
    Validations.of(dataSource).acknowledge({
      id: `AwsSolutions-IAM5[Resource::<${functionLogicalId}.Arn>:*]`,
      reason: 'Added by the Lambda data source grant: invokes this one function, also its versions and aliases.',
    });
    Validations.of(this.invitationResponseLambda).acknowledge({
      id: 'AwsSolutions-IAM4[Policy::arn:<AWS::Partition>:iam::aws:policy/service-role/AWSLambdaBasicExecutionRole]',
      reason: 'AWS managed policy that only allows writing the function logs to CloudWatch.',
    });
  }
}
