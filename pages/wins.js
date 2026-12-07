import Wins from '../src/pages/Wins';
import { getPublicTrackRecord, publicWinsPayload } from '../lib/track-record-public.js';

export default function WinsPage({ initial }) {
  return <Wins initial={initial} />;
}

export async function getServerSideProps({ res }) {
  res.setHeader('Cache-Control', 'public, s-maxage=900, stale-while-revalidate=3600');
  try {
    const initial = publicWinsPayload(await getPublicTrackRecord());
    return { props: { initial } };
  } catch (err) {
    console.error('[wins] track record unavailable:', err?.message || err);
    return { props: { initial: null } };
  }
}
