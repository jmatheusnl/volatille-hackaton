#!/usr/bin/env node
import * as cdk from 'aws-cdk-lib/core';
import { GithubOidcStack } from '../lib/github-oidc-stack';
import { InfraStack } from '../lib/infra-stack';

const app = new cdk.App();
const env = { account: process.env.CDK_DEFAULT_ACCOUNT, region: 'sa-east-1' };

// Infraestrutura independente do Hackaton.
new InfraStack(app, 'InfraStackHackaton', { env });

// Role OIDC exclusiva do novo repositório.
new GithubOidcStack(app, 'GithubOidcStackHackaton', {
  env,
  repository: 'jmatheusnl/volatille-hackaton',
  repositoryId: '1518322159',
  branch: 'main',
});
