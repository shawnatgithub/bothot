const sensitiveKeys = ['forwarded', '-ip', 'remote-', 'via', '-user'];

export const privacyDataCollection = {
  userInfo: false,
  cookies: false,
  httpHeaders: {
    request: { deny: sensitiveKeys },
    response: { deny: sensitiveKeys },
  },
  httpBodies: [],
  urlQueryParams: { deny: sensitiveKeys },
  genAI: { inputs: false, outputs: false },
  mcp: { inputs: false, outputs: false },
  databaseQueryData: false,
  queues: false,
  graphQL: { document: false, variables: false },
};
