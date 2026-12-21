import { Link } from 'react-router-dom';
import { PageHeader } from '../ui/components/PageHeader';

export function NotFound() {
  return (
    <>
      <PageHeader title="Η σελίδα δεν βρέθηκε" />
      <Link to="/" className="text-brand-700 underline dark:text-brand-400">
        Επιστροφή στην αρχική
      </Link>
    </>
  );
}
