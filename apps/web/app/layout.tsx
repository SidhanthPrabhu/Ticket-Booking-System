import './style.css';

export const metadata = {
  title: 'TicketFlow · Find your place',
  description: 'A local booking demo with numbered seats, standing tickets and simulated checkout.',
};

export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
