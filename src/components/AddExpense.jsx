import { useEffect, useState } from 'react';
import { CURRENCIES, convertAmount, formatCurrency } from '../utils/currency';

const STANDARD_TAX_OPTIONS = [
  { id: 'gst-5', label: 'Restaurant GST 5%', rate: 5 },
  { id: 'gst-18', label: 'Services GST 18%', rate: 18 },
  { id: 'gst-40', label: 'Luxury GST 40%', rate: 40 },
];

function toTwoDecimals(value) {
  return Number(value.toFixed(2));
}

export default function AddExpense({
  currentUser,
  groups,
  membersById,
  onSubmitExpense,
  onCancel,
  displayCurrency,
  editingExpense = null,
  taxCategories = [],
}) {
  const defaultGroupId = groups[0]?.id || '';
  const defaultGroupMembers = groups[0]?.members || [currentUser.id];
  const taxOptions = [...STANDARD_TAX_OPTIONS];

  const [description, setDescription] = useState('');
  const [groupId, setGroupId] = useState(defaultGroupId);
  const [payerId, setPayerId] = useState(currentUser.id);
  const [amount, setAmount] = useState('');
  const [currency, setCurrency] = useState('INR');
  const [category, setCategory] = useState('Food & Beverage');
  const [taxSelection, setTaxSelection] = useState('');
  const [customTaxValue, setCustomTaxValue] = useState('');
  const [splitType, setSplitType] = useState('equal');
  const [selectedMembers, setSelectedMembers] = useState(defaultGroupMembers);
  const [customShares, setCustomShares] = useState({});
  const [receiptUrl, setReceiptUrl] = useState('');
  const [error, setError] = useState('');

  const resolveTaxRate = (selection, value, currentBaseAmount) => {
    const selectedOption = taxOptions.find((item) => item.id === selection);

    if (selection === 'custom-rate') {
      return Number(value || 0);
    }

    if (selection === 'custom-amount') {
      const amountValue = Number(value || 0);
      return currentBaseAmount > 0 ? (amountValue / currentBaseAmount) * 100 : 0;
    }

    return Number(selectedOption?.rate || 0);
  };

  const resolveTaxAmount = (selection, value, currentBaseAmount) => {
    if (selection === 'custom-amount') {
      return Number(value || 0);
    }

    const rate = resolveTaxRate(selection, value, currentBaseAmount);
    return (currentBaseAmount * rate) / 100;
  };

  const getEditingBaseAmount = (expense) => {
    if (expense?.baseAmountOriginal !== undefined) {
      return Number(expense.baseAmountOriginal);
    }

    const savedTaxAmount = Number(expense?.taxAmountOriginal ?? expense?.taxAmount ?? 0);
    const savedTaxPercent = Number(expense?.taxPercent ?? 0);
    const savedOriginalAmount = Number(expense?.originalAmount ?? expense?.amount ?? 0);

    if (expense?.taxMode === 'custom-amount' && savedOriginalAmount > 0) {
      return Math.max(savedOriginalAmount - savedTaxAmount, 0);
    }

    if (savedTaxPercent > 0 && savedOriginalAmount > 0) {
      return savedOriginalAmount / (1 + savedTaxPercent / 100);
    }

    return savedOriginalAmount;
  };

  const syncTaxSelection = (nextSelection) => {
    setTaxSelection(nextSelection);
    const selectedOption = taxOptions.find((item) => item.id === nextSelection);

    if (selectedOption) {
      setCustomTaxValue(String(selectedOption.rate));
      return;
    }

    if (nextSelection === 'custom-rate') {
      setCustomTaxValue('');
      return;
    }

    if (nextSelection === 'custom-amount') {
      setCustomTaxValue('');
      return;
    }

    setCustomTaxValue('');
  };

  useEffect(() => {
    if (!editingExpense) {
      return;
    }

    setDescription(editingExpense.description || '');
    setGroupId(editingExpense.groupId || defaultGroupId);
    setPayerId(editingExpense.paidBy || currentUser.id);
    setAmount(String(getEditingBaseAmount(editingExpense) || ''));
    setCurrency(editingExpense.originalCurrency || 'INR');
    setCategory(editingExpense.category || 'Food & Beverage');
    const savedSelection = editingExpense.taxSelection || editingExpense.taxCategoryId || '';
    if (editingExpense.taxMode === 'custom-rate') {
      setTaxSelection('custom-rate');
      setCustomTaxValue(String(editingExpense.taxPercent ?? ''));
    } else if (editingExpense.taxMode === 'custom-amount') {
      setTaxSelection('custom-amount');
      setCustomTaxValue(String(editingExpense.taxAmountOriginal ?? editingExpense.taxAmount ?? ''));
    } else if (savedSelection && taxOptions.some((option) => option.id === savedSelection)) {
      setTaxSelection(savedSelection);
      setCustomTaxValue(String(taxOptions.find((option) => option.id === savedSelection)?.rate ?? ''));
    } else {
      setTaxSelection('');
      setCustomTaxValue('');
    }
    setSplitType(editingExpense.splitType || 'equal');
    setSelectedMembers(Object.keys(editingExpense.splits || {}));
    setCustomShares({});
    setReceiptUrl(editingExpense.receiptUrl || '');
  }, [editingExpense, defaultGroupId, currentUser.id]);

  const baseAmount = parseFloat(amount) || 0;
  const taxAmount = resolveTaxAmount(taxSelection, customTaxValue, baseAmount);
  const taxPercent = resolveTaxRate(taxSelection, customTaxValue, baseAmount);
  const grandTotalOriginal = baseAmount + taxAmount;
  const grandTotalInInr = convertAmount(grandTotalOriginal, currency, 'INR');
  const selectedTaxOption = taxOptions.find((option) => option.id === taxSelection);
  const taxSummaryLabel =
    taxSelection === 'custom-rate'
      ? 'Custom Tax Percentage'
      : taxSelection === 'custom-amount'
        ? 'Custom Tax Amount'
        : selectedTaxOption
          ? selectedTaxOption.label
          : 'No Tax';

  const activeGroup = groups.find((group) => group.id === groupId);
  const groupMembers = activeGroup?.members || [];

  const toggleMember = (memberId) => {
    setSelectedMembers((prev) => {
      if (prev.includes(memberId)) {
        if (prev.length === 1) {
          return prev;
        }
        return prev.filter((id) => id !== memberId);
      }
      return [...prev, memberId];
    });
  };

  const getComputedShare = (memberId) => {
    if (!selectedMembers.includes(memberId)) {
      return 0;
    }

    if (splitType === 'equal') {
      return selectedMembers.length ? grandTotalInInr / selectedMembers.length : 0;
    }

    if (splitType === 'exact') {
      return Number(customShares[memberId] || 0);
    }

    const percent = Number(customShares[memberId] || 0);
    return (grandTotalInInr * percent) / 100;
  };

  const validateAndSubmit = (event) => {
    event.preventDefault();

    if (!description.trim()) {
      setError('Please add a short description for this expense.');
      return;
    }

    if (!groupId) {
      setError('Please select a group.');
      return;
    }

    if (grandTotalOriginal <= 0) {
      setError('Expense amount should be greater than zero.');
      return;
    }

    if (selectedMembers.length === 0) {
      setError('Select at least one member for the split.');
      return;
    }

    const splits = {};
    selectedMembers.forEach((memberId) => {
      splits[memberId] = toTwoDecimals(getComputedShare(memberId));
    });

    const splitTotal = Object.values(splits).reduce((sum, value) => sum + value, 0);
    if (Math.abs(splitTotal - grandTotalInInr) > 0.5) {
      setError('Split values do not match the total amount. Please check shares.');
      return;
    }

    setError('');
    onSubmitExpense({
      expenseId: editingExpense?.id,
      groupId,
      description: description.trim(),
      category,
      amount: toTwoDecimals(grandTotalInInr),
      baseAmountOriginal: toTwoDecimals(baseAmount),
      taxAmountOriginal: toTwoDecimals(taxAmount),
      originalAmount: toTwoDecimals(grandTotalOriginal),
      originalCurrency: currency,
      paidBy: payerId,
      taxSelection: taxSelection || undefined,
      taxCategoryId: selectedTaxOption?.id || undefined,
      taxMode: taxSelection === 'custom-rate' ? 'custom-rate' : taxSelection === 'custom-amount' ? 'custom-amount' : taxSelection ? 'preset' : 'none',
      taxPercent: toTwoDecimals(taxPercent),
      splits,
      receiptUrl,
    });
  };

  const handleGroupChange = (nextGroupId) => {
    setGroupId(nextGroupId);
    const nextMembers = groups.find((group) => group.id === nextGroupId)?.members || [currentUser.id];
    setSelectedMembers(nextMembers);
    if (!nextMembers.includes(payerId)) {
      setPayerId(currentUser.id);
    }
  };

  return (
    <div className="animate-fade-in container" style={{ maxWidth: '800px' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '2rem' }}>
        <h2>Add New Expense</h2>
      </div>

      <div className="glass-panel" style={{ padding: '2rem' }}>
        <form onSubmit={validateAndSubmit}>
          {error && (
            <div className="badge badge-danger" style={{ marginBottom: '1rem', padding: '0.5rem 0.75rem' }}>
              {error}
            </div>
          )}

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1.5rem' }}>
            
            <div className="input-group">
              <label className="input-label">Description</label>
              <input
                type="text"
                className="input-field"
                placeholder="e.g., Dinner at Taj"
                value={description}
                onChange={(event) => setDescription(event.target.value)}
                required
              />
            </div>

            <div className="input-group">
              <label className="input-label">Group</label>
              <select className="input-field" value={groupId} onChange={(event) => handleGroupChange(event.target.value)}>
                {groups.map((group) => (
                  <option key={group.id} value={group.id}>
                    {group.icon} {group.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="input-group">
              <label className="input-label">Base Amount ({currency})</label>
              <input 
                type="number" 
                className="input-field" 
                placeholder="0.00" 
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                min="0"
                required 
              />
            </div>

            <div className="input-group">
              <label className="input-label">Expense Currency</label>
              <select className="input-field" value={currency} onChange={(event) => setCurrency(event.target.value)}>
                {CURRENCIES.map((item) => (
                  <option key={item.code} value={item.code}>{item.code}</option>
                ))}
              </select>
            </div>

            <div className="input-group">
              <label className="input-label">Category</label>
              <select className="input-field" value={category} onChange={(event) => setCategory(event.target.value)}>
                <option>Food & Beverage</option>
                <option>Travel</option>
                <option>Rent & Utilities</option>
                <option>Entertainment</option>
                <option>Household</option>
                <option>Other</option>
              </select>
            </div>

            <div className="input-group">
              <label className="input-label">Receipt URL</label>
              <input
                type="url"
                className="input-field"
                placeholder="https://..."
                value={receiptUrl}
                onChange={(event) => setReceiptUrl(event.target.value)}
              />
            </div>

            <div className="input-group">
              <label className="input-label">Paid By</label>
              <select className="input-field" value={payerId} onChange={(event) => setPayerId(event.target.value)}>
                {groupMembers.map((memberId) => (
                  <option key={memberId} value={memberId}>
                    {membersById[memberId]?.name || 'Unknown'}
                  </option>
                ))}
              </select>
            </div>

            <div className="input-group">
              <label className="input-label">Tax Bracket</label>
              <select
                className="input-field"
                value={taxSelection}
                onChange={(event) => syncTaxSelection(event.target.value)}
              >
                <option value="">No Tax</option>
                {taxOptions.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.label}
                  </option>
                ))}
                <option value="custom-rate">Custom Tax Percentage</option>
                <option value="custom-amount">Custom Tax Amount</option>
              </select>
            </div>

            {taxSelection === 'custom-rate' && (
              <div className="input-group">
                <label className="input-label">Custom Tax Percentage</label>
                <input
                  type="number"
                  className="input-field"
                  min="0"
                  step="0.01"
                  placeholder="Enter tax percentage"
                  value={customTaxValue}
                  onChange={(event) => setCustomTaxValue(event.target.value)}
                />
              </div>
            )}

            {taxSelection === 'custom-amount' && (
              <div className="input-group">
                <label className="input-label">Custom Tax Amount ({currency})</label>
                <input
                  type="number"
                  className="input-field"
                  min="0"
                  step="0.01"
                  placeholder="Enter tax amount"
                  value={customTaxValue}
                  onChange={(event) => setCustomTaxValue(event.target.value)}
                />
              </div>
            )}

          </div>

          {/* Tax Summary Block */}
          <div style={{ background: 'var(--bg-primary)', padding: '1.5rem', borderRadius: 'var(--radius-md)', marginTop: '1rem', border: '1px solid var(--border)' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '0.5rem' }}>
              <span className="text-muted">Base Amount:</span>
              <span>{formatCurrency(baseAmount, currency)}</span>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '0.5rem' }}>
              <span className="text-muted">Tax Amount ({taxSummaryLabel}{taxSelection === 'custom-rate' ? ` - ${taxPercent.toFixed(2)}%` : ''}):</span>
              <span>{formatCurrency(taxAmount, currency)}</span>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', borderTop: '1px dashed var(--border)', paddingTop: '0.5rem', marginTop: '0.5rem', fontWeight: 700, fontSize: '1.2rem' }}>
              <span>Grand Total:</span>
              <span className="gradient-text">{formatCurrency(grandTotalOriginal, currency)}</span>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: '0.4rem' }}>
              <span className="text-muted">Stored in INR:</span>
              <span>{formatCurrency(grandTotalInInr, 'INR')}</span>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: '0.25rem' }}>
              <span className="text-muted">Display currency preview:</span>
              <span>{formatCurrency(convertAmount(grandTotalInInr, 'INR', displayCurrency), displayCurrency)}</span>
            </div>
          </div>

          <div style={{ marginTop: '2rem' }}>
            <h3 style={{ marginBottom: '1rem', fontSize: '1.1rem' }}>Split Options</h3>
            <div style={{ display: 'flex', gap: '1rem', marginBottom: '1.5rem' }}>
              <button 
                type="button" 
                className={`btn ${splitType === 'equal' ? 'btn-primary' : 'btn-secondary'}`}
                onClick={() => setSplitType('equal')}
              >
                Equal
              </button>
              <button 
                type="button" 
                className={`btn ${splitType === 'exact' ? 'btn-primary' : 'btn-secondary'}`}
                onClick={() => setSplitType('exact')}
              >
                Exact Amounts
              </button>
              <button 
                type="button" 
                className={`btn ${splitType === 'percent' ? 'btn-primary' : 'btn-secondary'}`}
                onClick={() => setSplitType('percent')}
              >
                Percentages
              </button>
            </div>

            <div className="member-pills" style={{ marginBottom: '1rem' }}>
              {groupMembers.map((memberId) => {
                const selected = selectedMembers.includes(memberId);
                return (
                  <button
                    key={memberId}
                    type="button"
                    className={`member-pill ${selected ? 'is-selected' : ''}`}
                    onClick={() => toggleMember(memberId)}
                  >
                    {membersById[memberId]?.name || 'Unknown'}
                  </button>
                );
              })}
            </div>

            <div className="card" style={{ padding: '1rem' }}>
              <p className="text-muted" style={{ fontSize: '0.875rem', marginBottom: '1rem' }}>
                {splitType === 'equal' && "The total amount will be divided equally among selected members."}
                {splitType === 'exact' && "Specify the exact amount each person owes. Total must match Grand Total."}
                {splitType === 'percent' && "Specify percentage share for each person. Total must be 100%."}
              </p>
              
              {selectedMembers.map((memberId, index) => (
                <div
                  key={memberId}
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    padding: '0.5rem 0',
                    borderBottom: index === selectedMembers.length - 1 ? 'none' : '1px solid var(--border-light)',
                  }}
                >
                  <span>{membersById[memberId]?.name || 'Unknown'}</span>
                  {splitType === 'equal' ? (
                    <span>{formatCurrency(convertAmount(getComputedShare(memberId), 'INR', displayCurrency), displayCurrency)}</span>
                  ) : (
                    <input
                      type="number"
                      min="0"
                      className="input-field"
                      style={{ width: '130px', padding: '0.4rem' }}
                      value={customShares[memberId] || ''}
                      onChange={(event) => {
                        const value = event.target.value;
                        setCustomShares((prev) => ({ ...prev, [memberId]: value }));
                      }}
                      placeholder={splitType === 'percent' ? '%' : '₹'}
                    />
                  )}
                </div>
              ))}
            </div>
          </div>

          <div style={{ marginTop: '2rem', display: 'flex', justifyContent: 'flex-end', gap: '1rem' }}>
            <button type="button" className="btn btn-secondary" onClick={onCancel}>Cancel</button>
            <button type="submit" className="btn btn-primary">Save Expense</button>
          </div>
        </form>
      </div>
    </div>
  );
}
