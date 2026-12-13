import type { MastraClient } from '@mastra/client-js';
import { useQuery } from '@tanstack/react-query';
import type { UseQueryResult } from '@tanstack/react-query';

import { useMastraClient } from '../../mastra-client-context';

/** The registered bots, from code and created at runtime, each with its id, its name and the ids of its two agents. */
export const useBots = (): UseQueryResult<Awaited<ReturnType<MastraClient['listBots']>>, Error> => {
  const client = useMastraClient();
  return useQuery({ queryKey: ['bots'], queryFn: () => client.listBots() });
};
