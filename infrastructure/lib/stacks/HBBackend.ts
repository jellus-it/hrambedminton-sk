import { Stack, StackProps } from 'aws-cdk-lib';
import { Construct } from 'constructs';
import { ApiConstruct } from '../constructs/ApiConstruct';
import { AuthConstruct } from '../constructs/AuthConstruct';
import { DatabaseConstruct } from '../constructs/DatabaseConstruct';
import { EventBusConstruct } from '../constructs/EventBusConstruct';
import { SecretsConstruct } from '../constructs/SecretsConstruct';
import { SlackNotificationsConstruct } from '../constructs/SlackNotificationsConstruct';
import { McpConstruct } from '../constructs/McpConstruct';
import { EmailConfig, EmailConstruct } from '../constructs/EmailConstruct';
import { EmailNotificationsConstruct } from '../constructs/EmailNotificationsConstruct';
import { InvitationsConstruct } from '../constructs/InvitationsConstruct';

export interface HBBackendProps extends StackProps {
  stage?: string;
  email: EmailConfig;
  /** Webapp origin used in links in emails, without a trailing slash */
  webappUrl: string;
}

export class HBBackend extends Stack {
  constructor(scope: Construct, id: string, props: HBBackendProps) {
    super(scope, id, props);

    const database = new DatabaseConstruct(this, 'HBDatabaseConstruct');

    const eventBus = new EventBusConstruct(this, 'HBEventBusConstruct');

    const secrets = new SecretsConstruct(this, 'HBSecretsConstruct');

    const email = new EmailConstruct(this, 'HBEmailConstruct', props.email);

    const auth = new AuthConstruct(this, 'HBAuthConstruct', {
      table: database.table,
      eventBus: eventBus.eventBus,
      email,
    });

    const api = new ApiConstruct(this, 'HBApiConstruct', {
      userPool: auth.userPool,
      table: database.table,
    });

    new InvitationsConstruct(this, 'HBInvitationsConstruct', {
      api: api.api,
      table: database.table,
    });

    new SlackNotificationsConstruct(this, 'HBSlackNotificationsConstruct', {
      secret: secrets.secrets,
      eventBus: eventBus.eventBus,
    });

    new EmailNotificationsConstruct(this, 'HBEmailNotificationsConstruct', {
      table: database.table,
      eventBus: eventBus.eventBus,
      email,
      webappUrl: props.webappUrl,
    });

    new McpConstruct(this, 'HBMcpConstruct', {
      api: api.api,
      userPool: auth.userPool,
      userPoolDomain: auth.userPoolDomain,
    });
  }
}
