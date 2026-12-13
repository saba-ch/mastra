import { ABORT_BOT_ROUTE, CREATE_BOT_ROUTE, LIST_BOTS_ROUTE } from '../../handlers/bots';

export const BOTS_ROUTES = [LIST_BOTS_ROUTE, CREATE_BOT_ROUTE, ABORT_BOT_ROUTE] as const;
