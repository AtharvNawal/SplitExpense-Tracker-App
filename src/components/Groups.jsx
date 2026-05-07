import { useState } from 'react';
import { convertAmount, formatCurrency } from '../utils/currency';

export default function Groups({
  currentUser,
  groups,
  expenses,
  allMembers,
  membersById,
  onCreateGroup,
  onAddMemberToGroup,
  onJoinGroup,
  onRemoveMemberFromGroup,
  displayCurrency,
}) {
  const [showForm, setShowForm] = useState(false);
  const [groupName, setGroupName] = useState('');
  const [groupIcon, setGroupIcon] = useState('👥');
  const [selectedMemberByGroup, setSelectedMemberByGroup] = useState({});
  const [inviteEmailByGroup, setInviteEmailByGroup] = useState({});
  const [inviteStatusByGroup, setInviteStatusByGroup] = useState({});

  const createGroup = (event) => {
    event.preventDefault();
    if (!groupName.trim()) {
      return;
    }

    onCreateGroup({
      name: groupName.trim(),
      icon: groupIcon,
      members: [currentUser.id],
    });

    setGroupName('');
    setGroupIcon('👥');
    setShowForm(false);
  };

  return (
    <div className="animate-fade-in">
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '2rem' }}>
        <h2>Groups</h2>
        <button className="btn btn-primary" onClick={() => setShowForm((prev) => !prev)}>
          + New Group
        </button>
      </div>

      {showForm && (
        <form className="card" style={{ marginBottom: '1.5rem' }} onSubmit={createGroup}>
          <div style={{ display: 'grid', gridTemplateColumns: '100px 1fr auto', gap: '1rem', alignItems: 'end' }}>
            <div className="input-group" style={{ marginBottom: 0 }}>
              <label className="input-label">Icon</label>
              <input className="input-field" value={groupIcon} onChange={(event) => setGroupIcon(event.target.value)} maxLength={2} />
            </div>
            <div className="input-group" style={{ marginBottom: 0 }}>
              <label className="input-label">Group Name</label>
              <input
                className="input-field"
                placeholder="Weekend Trip"
                value={groupName}
                onChange={(event) => setGroupName(event.target.value)}
                required
              />
            </div>
            <button className="btn btn-secondary" type="submit">Create</button>
          </div>
        </form>
      )}

      <div className="groups-grid">
        {groups.map((group) => {
          const groupExpenses = expenses.filter((expense) => expense.groupId === group.id);
          const groupTotal = groupExpenses.reduce((sum, expense) => sum + expense.amount, 0);
          const isAdmin = group.createdBy === currentUser.id;
          const availableMembers = allMembers.filter((member) => !group.members.includes(member.id));
          const selectedMember = selectedMemberByGroup[group.id] || availableMembers[0]?.id || '';

          return (
            <div key={group.id} className="card">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem' }}>
                <h3 style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                  <span>{group.icon}</span> {group.name}
                </h3>
                <span className={`badge ${isAdmin ? 'badge-primary' : 'badge-warning'}`}>
                  {isAdmin ? 'You are Admin' : 'Member'}
                </span>
              </div>

              <p className="text-muted" style={{ fontSize: '0.875rem', marginBottom: '1.2rem' }}>
                {group.members.length} Members • Total Spent: {formatCurrency(convertAmount(groupTotal, 'INR', displayCurrency), displayCurrency)}
              </p>

              <h4 style={{ fontSize: '0.875rem', textTransform: 'uppercase', color: 'var(--text-muted)', marginBottom: '0.5rem' }}>
                Members
              </h4>
              <ul style={{ listStyle: 'none', padding: 0, marginBottom: '1rem' }}>
                {group.members.map((memberId, index) => (
                  <li
                    key={memberId}
                    style={{
                      padding: '0.5rem 0',
                      display: 'flex',
                      justifyContent: 'space-between',
                      borderBottom: index === group.members.length - 1 ? 'none' : '1px solid var(--border-light)',
                    }}
                  >
                    <span>
                      {memberId === currentUser.id ? 'You' : membersById[memberId]?.name || 'Unknown'}
                      {group.createdBy === memberId && (
                        <span className="text-muted" style={{ fontSize: '0.75rem' }}> (Admin)</span>
                      )}
                    </span>
                    {isAdmin && memberId !== currentUser.id && (
                      <button
                        className="btn btn-secondary"
                        type="button"
                        style={{ padding: '0.35rem 0.65rem', fontSize: '0.76rem' }}
                        onClick={() => onRemoveMemberFromGroup?.(group.id, memberId)}
                      >
                        Remove
                      </button>
                    )}
                  </li>
                ))}
              </ul>

              {isAdmin && (
                <div style={{ marginBottom: '1rem' }}>
                  <p className="text-muted" style={{ fontSize: '0.82rem', marginBottom: '0.45rem' }}>
                    Add member to this group
                  </p>
                  <div style={{ display: 'flex', gap: '0.5rem' }}>
                    <select
                      className="input-field"
                      value={selectedMember}
                      onChange={(event) => {
                        const value = event.target.value;
                        setSelectedMemberByGroup((prev) => ({ ...prev, [group.id]: value }));
                      }}
                      disabled={availableMembers.length === 0}
                    >
                      {availableMembers.length === 0 && <option value="">No members available</option>}
                      {availableMembers.map((member) => (
                        <option key={member.id} value={member.id}>{member.name}</option>
                      ))}
                    </select>
                    <button
                      className="btn btn-secondary"
                      type="button"
                      disabled={!selectedMember || availableMembers.length === 0}
                      onClick={() => {
                        onAddMemberToGroup(group.id, selectedMember, null);
                        setSelectedMemberByGroup((prev) => ({
                          ...prev,
                          [group.id]: '',
                        }));
                      }}
                    >
                      Add
                    </button>
                  </div>

                  <div style={{ display: 'flex', gap: '0.5rem', marginTop: '0.6rem' }}>
                    <input
                      className="input-field"
                      type="email"
                      placeholder="Invite by email"
                      value={inviteEmailByGroup[group.id] || ''}
                      onChange={(event) => {
                        const value = event.target.value;
                        setInviteEmailByGroup((prev) => ({ ...prev, [group.id]: value }));
                      }}
                    />
                    <button
                      className="btn btn-primary"
                      type="button"
                      disabled={!inviteEmailByGroup[group.id]?.trim()}
                      onClick={() => {
                        const email = (inviteEmailByGroup[group.id] || '').trim();
                        if (!email) return;
                        Promise.resolve(onAddMemberToGroup(group.id, null, email)).then((result) => {
                          const status = result?.emailStatus;
                          setInviteStatusByGroup((prev) => ({
                            ...prev,
                            [group.id]: status?.sent
                              ? `Invite email sent to ${email}`
                              : status?.reason === 'smtp_not_configured'
                                ? 'Invite saved, but email is not configured yet.'
                                : 'Invite saved.',
                          }));
                        });
                        setInviteEmailByGroup((prev) => ({ ...prev, [group.id]: '' }));
                      }}
                    >
                      Invite
                    </button>
                  </div>

                  {inviteStatusByGroup[group.id] && (
                    <p className="text-muted" style={{ marginTop: '0.5rem', fontSize: '0.8rem' }}>
                      {inviteStatusByGroup[group.id]}
                    </p>
                  )}
                </div>
              )}

              <div className="group-meta-row">
                <span className="text-muted">Expenses</span>
                <span style={{ fontWeight: 700 }}>{groupExpenses.length}</span>
              </div>
            </div>
          );
        })}
      </div>

    </div>
  );
}
