import './style.css';

export const metadata = {
  title: 'TicketFlow · Find your place',
  description:
    'PostgreSQL-authoritative event ticketing with curved-arc seat maps, 10-minute holds, Hybrid RAG policy search, and simulated checkout.',
};

export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
