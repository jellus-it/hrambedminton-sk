import * as cdk from 'aws-cdk-lib';
import { Validations } from 'aws-cdk-lib';
import * as cognito from 'aws-cdk-lib/aws-cognito';
import * as dynamodb from 'aws-cdk-lib/aws-dynamodb';
import * as iam from 'aws-cdk-lib/aws-iam';
import * as lambda from 'aws-cdk-lib/aws-lambda';
import * as lambdaNodejs from 'aws-cdk-lib/aws-lambda-nodejs';
import * as logs from 'aws-cdk-lib/aws-logs';
import * as events from 'aws-cdk-lib/aws-events';
import * as path from 'path';
import { Construct } from 'constructs';
import { getSuffix } from '../utils';
import { tableIndexesNagFindingId } from './DatabaseConstruct';
import { EmailConstruct } from './EmailConstruct';

const CODE_EMAIL_SUBJECT = 'Váš prihlasovací kód do HramBedminton.sk';
const CODE_EMAIL_BODY =
  '<p>Váš prihlasovací kód do HramBedminton.sk je <strong>{####}</strong>.</p>' +
  '<p>Ak ste sa neprihlasovali, tento e-mail ignorujte a kód nikomu neposielajte.</p>';

export interface AuthConstructProps {
  table: dynamodb.Table;
  eventBus: events.EventBus;
  /** Sender of the emails with sign-up and sign-in codes */
  email: EmailConstruct;
}

export class AuthConstruct extends Construct {
  public readonly userPool: cognito.UserPool;
  public readonly userPoolClient: cognito.UserPoolClient;
  public readonly userPoolDomain: cognito.UserPoolDomain;

  constructor(scope: Construct, id: string, props: AuthConstructProps) {
    super(scope, id);

    this.userPool = new cognito.UserPool(this, 'HramBedmintonUserPool', {
      userPoolName: `HBUserPool-${getSuffix(this)}`,
      selfSignUpEnabled: true,
      // Email codes (EMAIL_OTP) need at least Essentials
      featurePlan: cognito.FeaturePlan.ESSENTIALS,
      signInPolicy: {
        allowedFirstAuthFactors: {
          // Cognito does not allow turning passwords off, but the webapp does not offer them
          password: true,
          emailOtp: true,
        },
      },
      signInAliases: {
        email: true,
        username: false,
      },
      autoVerify: {
        email: true,
      },
      standardAttributes: {
        email: {
          required: true,
          mutable: true,
        },
        // Required attributes cannot be changed on an existing pool. The webapp sends the email as a placeholder,
        // the real name is stored only in DynamoDB (Mutation.updateMe).
        fullname: {
          required: true,
          mutable: true,
        },
      },
      // Users with MFA cannot sign in with an email code
      mfa: cognito.Mfa.OFF,
      // Email codes cannot be sent with the default Cognito sender, only through SES
      email: cognito.UserPoolEmail.withSES({
        fromEmail: props.email.fromAddress,
        fromName: props.email.fromName,
        sesRegion: cdk.Stack.of(this).region,
        sesVerifiedDomain: props.email.domainName,
      }),
      // Email with the first code, when the account is created
      userVerification: {
        emailStyle: cognito.VerificationEmailStyle.CODE,
        emailSubject: CODE_EMAIL_SUBJECT,
        emailBody: CODE_EMAIL_BODY,
      },
      passwordPolicy: {
        minLength: 8,
        requireLowercase: true,
        requireUppercase: true,
        requireDigits: true,
        requireSymbols: true,
        tempPasswordValidity: cdk.Duration.days(7),
      },
      accountRecovery: cognito.AccountRecovery.EMAIL_ONLY,
      removalPolicy: cdk.RemovalPolicy.RETAIN,
    });

    // Cognito checks the SES identity when the pool is updated
    this.userPool.node.addDependency(props.email.emailIdentity);

    // Email with the code for every later sign-in, not supported by the L2 construct
    const cfnUserPool = this.userPool.node.defaultChild as cognito.CfnUserPool;
    cfnUserPool.emailAuthenticationSubject = CODE_EMAIL_SUBJECT;
    cfnUserPool.emailAuthenticationMessage = CODE_EMAIL_BODY;

    const postConfirmationLambda = new lambdaNodejs.NodejsFunction(this, 'PostConfirmationLambda', {
      functionName: `HBPostConfirmation-${getSuffix(this)}`,
      runtime: lambda.Runtime.NODEJS_26_X,
      architecture: lambda.Architecture.ARM_64,
      memorySize: 256,
      timeout: cdk.Duration.seconds(10),
      entry: path.join(__dirname, '../../src/postConfirmation.ts'),
      handler: 'handler',
      environment: {
        POWERTOOLS_SERVICE_NAME: 'hrambedminton-sk',
        TABLE_NAME: props.table.tableName,
        EVENT_BUS_NAME: props.eventBus.eventBusName,
      },
      logGroup: new logs.LogGroup(this, 'HBPostConfirmationLogGroup', {
        logGroupName: `hb/lambda/HBPostConfirmation-${getSuffix(this)}`,
        retention: logs.RetentionDays.TWO_WEEKS,
        removalPolicy: cdk.RemovalPolicy.DESTROY,
      }),
    });

    props.table.grantReadWriteData(postConfirmationLambda);
    props.eventBus.grantPutEventsTo(postConfirmationLambda);

    Validations.of(postConfirmationLambda).acknowledge({
      id: 'AwsSolutions-IAM4[Policy::arn:<AWS::Partition>:iam::aws:policy/service-role/AWSLambdaBasicExecutionRole]',
      reason: 'AWS managed policy that only allows writing the function logs to CloudWatch.',
    });
    Validations.of(postConfirmationLambda).acknowledge({
      id: tableIndexesNagFindingId(props.table),
      reason: 'Added by table.grantReadWriteData() for the indexes of this table only.',
    });
    Validations.of(this.userPool).acknowledge({
      id: 'AwsSolutions-COG8',
      reason:
        'Deferred: Cognito Plus feature plan (threat protection) is billed per active user. Revisit with more users.',
    });
    Validations.of(this.userPool).acknowledge({
      id: 'AwsSolutions-COG2',
      reason: 'Users sign in with a one-time code sent by email, which Cognito does not support together with MFA.',
    });

    this.userPool.addTrigger(cognito.UserPoolOperation.POST_CONFIRMATION, postConfirmationLambda);
    // Invited users have no sign-up, and an account can be confirmed by a sign-in code. Neither runs post confirmation.
    this.userPool.addTrigger(cognito.UserPoolOperation.POST_AUTHENTICATION, postConfirmationLambda);

    // A separate policy, because in the default one the Lambda would depend on the pool and the pool on the Lambda
    new iam.Policy(this, 'PostConfirmationUserPoolPolicy', {
      statements: [
        new iam.PolicyStatement({
          actions: ['cognito-idp:AdminSetUserPassword'],
          resources: [this.userPool.userPoolArn],
        }),
      ],
    }).attachToRole(postConfirmationLambda.role as iam.IRole);

    this.userPoolClient = this.userPool.addClient('HBUserPoolClient', {
      userPoolClientName: `HBWebApp-${getSuffix(this)}`,
      authFlows: {
        // Choice-based sign-in (USER_AUTH), the only flow with email codes
        user: true,
      },
      generateSecret: false,
      preventUserExistenceErrors: true,
    });

    // Hosted sign-in page used by OAuth clients (MCP clients, see McpConstruct), the webapp keeps its own sign-in form
    this.userPoolDomain = this.userPool.addDomain('HBUserPoolDomain', {
      cognitoDomain: {
        domainPrefix: `hrambedminton-${getSuffix(this)}`,
      },
      managedLoginVersion: cognito.ManagedLoginVersion.NEWER_MANAGED_LOGIN,
    });
  }
}
