import { DataList, DataListSkeleton } from '@mastra/playground-ui/components/DataList';
import { EmptyState } from '@mastra/playground-ui/components/EmptyState';
import { PageLayout } from '@mastra/playground-ui/components/PageLayout';
import { useLinkComponent } from '@mastra/playground-ui/lib/framework';
import { useBots } from '@mastra/react/hooks/bots';
import { PageBreadcrumbs } from '@/components/ui/page-breadcrumbs';
import { navCrumb } from '@/domains/navigation/crumbs';

const crumbs = [navCrumb('/bots')];

function BotsBody() {
  const { data: bots, isPending, error } = useBots();
  const { Link } = useLinkComponent();

  if (isPending) return <DataListSkeleton columns="1fr 1fr 1fr" />;
  if (error)
    return <EmptyState tone="error" variant="fill" titleSlot="Failed to load bots" descriptionSlot={error.message} />;
  if (bots.length === 0) {
    return (
      <EmptyState variant="fill" titleSlot="No bots yet" descriptionSlot="Bots in your Mastra config show up here." />
    );
  }

  return (
    <DataList columns="1fr 1fr 1fr">
      <DataList.Top>
        <DataList.TopCell>Name</DataList.TopCell>
        <DataList.TopCell>Agent</DataList.TopCell>
        <DataList.TopCell>Thread agent</DataList.TopCell>
      </DataList.Top>
      {bots.map(bot => (
        <DataList.RowLink key={bot.id} to={`/bots/${bot.id}`} LinkComponent={Link}>
          <DataList.NameCell>{bot.name ?? bot.id}</DataList.NameCell>
          <DataList.TextCell>{bot.agent}</DataList.TextCell>
          <DataList.TextCell>{bot.threadAgent}</DataList.TextCell>
        </DataList.RowLink>
      ))}
    </DataList>
  );
}

export default function Bots() {
  return (
    <PageLayout variant="page" breadcrumbs={<PageBreadcrumbs crumbs={crumbs} />}>
      <h1 className="sr-only">Bots</h1>
      <BotsBody />
    </PageLayout>
  );
}
