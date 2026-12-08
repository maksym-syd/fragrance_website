import { Link, useParams } from 'react-router-dom';
import { profilePath } from '../lib/profile';
import type { Member } from '../lib/types';

/** A member's name, linking to their profile. Shows "You" when `you` is set. */
export default function MemberLink({
  member,
  you = false,
  className = 'member-link',
}: {
  member: Pick<Member, 'id' | 'display_name'>;
  you?: boolean;
  className?: string;
}) {
  const { code = '' } = useParams();
  return (
    <Link className={className} to={profilePath(code, member.id)}>
      {you ? 'You' : member.display_name}
    </Link>
  );
}
