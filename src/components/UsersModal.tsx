import React, { useEffect, useState } from 'react';
import {
  createStaffUserAsAdmin,
  listAuthorizedUsers,
  MAX_STAFF_USERS,
  removeAuthorizedUser,
  type AuthSession,
  type AuthUser
} from '../utils/clientAuth';
import { PasswordField } from './PasswordField';

interface UsersModalProps {
  isOpen: boolean;
  session: AuthSession;
  onClose: () => void;
  onUsersUpdated: (staffCount: number) => void;
}

export const UsersModal: React.FC<UsersModalProps> = ({
  isOpen,
  session,
  onClose,
  onUsersUpdated
}) => {
  const [users, setUsers] = useState<AuthUser[]>([]);
  const [loading, setLoading] = useState(false);
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');

  const countStaff = (list: AuthUser[]) => list.filter((u) => u.role === 'staff').length;

  const loadUsers = async () => {
    setLoading(true);
    setError('');
    try {
      const list = await listAuthorizedUsers(session);
      setUsers(list);
      onUsersUpdated(countStaff(list));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load users.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (isOpen) {
      void loadUsers();
    }
  }, [isOpen]);

  if (!isOpen) return null;

  const isAdmin = session.user.role === 'admin';
  const staffCount = countStaff(users);
  const canAddStaffUser = isAdmin && staffCount < MAX_STAFF_USERS;

  const handleAddUser = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setInfo('');
    try {
      const created = await createStaffUserAsAdmin(session, username, email, password);
      const nextList = [...users, created];
      setUsers(nextList);
      onUsersUpdated(countStaff(nextList));
      setUsername('');
      setEmail('');
      setPassword('');
      setInfo(
        `Created Staff User "${created.name}" (${created.email}). They can now sign in and view/add advances.`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to add staff user.');
    }
  };

  const handleDelete = async (targetEmail: string) => {
    setError('');
    setInfo('');
    try {
      await removeAuthorizedUser(session, targetEmail);
      const nextList = users.filter((u) => u.email !== targetEmail);
      setUsers(nextList);
      onUsersUpdated(countStaff(nextList));
      setInfo(`Removed Staff User ${targetEmail}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to remove user.');
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/45 flex items-center justify-center p-3"
      onClick={onClose}
    >
      <div className="bevel-out w-full max-w-lg shadow-2xl" onClick={(e) => e.stopPropagation()}>
        <div className="saral-titlebar">
          <span>
            Users Under Admin ({staffCount} / {MAX_STAFF_USERS} Staff Users)
          </span>
          <button type="button" onClick={onClose} className="win-mini-btn text-black w-5 h-4">
            ✕
          </button>
        </div>

        <div className="p-3 space-y-3 bg-[#d4d0c8]">
          <div className="bevel-in bg-[#ffffe1] p-2 text-[11px] text-black leading-relaxed">
            <strong>Admin + 2 Separate Users Under Admin:</strong> You can create up to{' '}
            <strong>2 separate Staff Users</strong> under your Admin account. All accounts share
            the same company employees, Company IDs, and advances. Staff Users can only add
            employees and advance amounts; only <strong>Admin</strong> sets monthly salary
            deductions and views full user audit logs.
          </div>

          <fieldset className="saral-group">
            <legend>
              Authorized Accounts (1 Admin + {staffCount}/{MAX_STAFF_USERS} Staff Users)
            </legend>
            <div className="bevel-in bg-white">
              <table className="saral-table">
                <thead>
                  <tr>
                    <th>Username</th>
                    <th>Email</th>
                    <th>Role</th>
                    <th>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {loading ? (
                    <tr>
                      <td colSpan={4} className="text-center py-3">
                        Loading accounts...
                      </td>
                    </tr>
                  ) : users.length === 0 ? (
                    <tr>
                      <td colSpan={4} className="text-center py-3 text-gray-600">
                        Active Admin: {session.user.name} ({session.user.email})
                      </td>
                    </tr>
                  ) : (
                    users.map((u) => (
                      <tr key={u.email}>
                        <td className="font-semibold">{u.name}</td>
                        <td>{u.email}</td>
                        <td className="text-center font-bold uppercase text-[11px] text-[#0a246a]">
                          {u.role === 'admin' ? 'Admin' : 'Staff User'}
                        </td>
                        <td className="text-center">
                          {isAdmin && u.role !== 'admin' ? (
                            <button
                              type="button"
                              onClick={() => handleDelete(u.email)}
                              className="win-mini-btn px-2 text-[#800000] text-[11px]"
                            >
                              Remove
                            </button>
                          ) : (
                            <span className="text-[11px] text-gray-500">Admin</span>
                          )}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </fieldset>

          {canAddStaffUser && (
            <form onSubmit={handleAddUser}>
              <fieldset className="saral-group space-y-2">
                <legend>
                  Add Staff User {staffCount + 1} of {MAX_STAFF_USERS}
                </legend>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <div>
                    <label className="block text-[11px] font-bold mb-0.5">Username</label>
                    <input
                      type="text"
                      required
                      minLength={2}
                      value={username}
                      onChange={(e) => setUsername(e.target.value)}
                      placeholder="e.g. SiteUser1"
                      className="win-input w-full"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold mb-0.5">Email</label>
                    <input
                      type="email"
                      required
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="user1@company.com"
                      className="win-input w-full"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold mb-0.5">Password</label>
                    <PasswordField
                      required
                      minLength={6}
                      autoComplete="new-password"
                      value={password}
                      onChange={setPassword}
                      placeholder="Min 6 chars"
                    />
                  </div>
                </div>
                <div className="flex justify-end">
                  <button type="submit" className="glossy-cyan-btn px-4">
                    Create Staff User {staffCount + 1}
                  </button>
                </div>
              </fieldset>
            </form>
          )}

          {!canAddStaffUser && isAdmin && staffCount >= MAX_STAFF_USERS && (
            <div className="text-[11px] font-semibold text-[#0a246a]">
              2/2 Staff User slots under Admin are filled. Remove a Staff User above if you want to
              replace them.
            </div>
          )}

          {error && (
            <div className="bevel-in bg-[#ff9999] text-[#660000] font-bold text-[11px] px-2 py-1">
              {error}
            </div>
          )}
          {info && (
            <div className="bevel-in bg-[#c8f5c8] text-[#004d00] font-bold text-[11px] px-2 py-1">
              {info}
            </div>
          )}

          <div className="flex justify-end">
            <button type="button" onClick={onClose} className="glossy-cyan-btn px-4">
              Close
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
