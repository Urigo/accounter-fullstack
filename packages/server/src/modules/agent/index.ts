import { createModule } from 'graphql-modules';
import { AgentFeedbackProvider } from './providers/agent-feedback.provider.js';
import { agentFeedbackResolvers } from './resolvers/agent-feedback.resolver.js';
import agent from './typeDefs/agent.graphql.js';

const __dirname = import.meta.dirname;

export const agentModule = createModule({
  id: 'agent',
  dirname: __dirname,
  typeDefs: [agent],
  resolvers: [agentFeedbackResolvers],
  providers: () => [AgentFeedbackProvider],
});

export * as AgentTypes from './types.js';
