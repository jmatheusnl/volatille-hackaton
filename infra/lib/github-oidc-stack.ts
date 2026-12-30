import * as cdk from 'aws-cdk-lib';
import * as iam from 'aws-cdk-lib/aws-iam';
import { Construct } from 'constructs';

type GithubOidcStackProps = cdk.StackProps & {
  repository: string;
  repositoryId: string;
  branch: string;
};

export class GithubOidcStack extends cdk.Stack {
  constructor(scope: Construct, id: string, props: GithubOidcStackProps) {
    super(scope, id, props);

    const existingProviderArn = this.node.tryGetContext('oidcProviderArn') as string | undefined;

    if (!existingProviderArn) {
      throw new Error(
        'Informe o ARN do provedor OIDC existente usando -c oidcProviderArn=...',
      );
    }

    const provider = iam.OpenIdConnectProvider.fromOpenIdConnectProviderArn(
      this,
      'GitHubOidcProvider',
      existingProviderArn,
    );

    const deployRole = new iam.Role(this, 'GitHubDeployRole', {
      assumedBy: new iam.WebIdentityPrincipal(
        provider.openIdConnectProviderArn,
        {
          StringEquals: {
            'token.actions.githubusercontent.com:aud': 'sts.amazonaws.com',
            'token.actions.githubusercontent.com:sub':
              `repo:jmatheusnl@145486576/${props.repository.split('/')[1]}@${props.repositoryId}:ref:refs/heads/${props.branch}`,          },
        },
      ),
      description: `Role OIDC para deploy do ${props.repository} na branch ${props.branch}`,
    });

    // Permite assumir as roles de deploy criadas pelo CDK Bootstrap.
    deployRole.addToPolicy(
      new iam.PolicyStatement({
        actions: ['sts:AssumeRole'],
        resources: [`arn:aws:iam::${this.account}:role/cdk-*`],
      }),
    );

    new cdk.CfnOutput(this, 'DeployRoleArn', {
      value: deployRole.roleArn,
    });
  }
}
