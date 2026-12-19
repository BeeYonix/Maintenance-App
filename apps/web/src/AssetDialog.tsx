import React from 'react';

type Site = { id: string; name: string; code: string };
type Category = { id: string; name: string; code: string };
export type AssetDialogMode = 'add' | 'import' | 'category';

export function AssetDialog({ mode, sites, categories, onClose, onCreate, onImport, onCategory }: {
  mode: AssetDialogMode;
  sites: Site[];
  categories: Category[];
  onClose: () => void;
  onCreate: (input: { siteCode: string; name: string; description?: string; categoryId?: string }) => Promise<void>;
  onImport: (file: File) => Promise<void>;
  onCategory: (input: { name: string; code: string }) => Promise<void>;
}) {
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState('');
  const closeButton = React.useRef<HTMLButtonElement>(null);
  React.useEffect(() => {
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.body.style.overflow = previous; };
  }, []);
  React.useEffect(() => {
    closeButton.current?.focus();
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape' && !busy) onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [busy, onClose]);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true); setError('');
    const form = new FormData(event.currentTarget);
    try {
      if (mode === 'add') {
        const categoryId = String(form.get('categoryId') || '');
        const description = String(form.get('description') || '').trim();
        await onCreate({ siteCode: String(form.get('siteCode')), name: String(form.get('name')).trim(), ...(description ? { description } : {}), ...(categoryId ? { categoryId } : {}) });
      } else if (mode === 'import') {
        const file = form.get('file');
        if (!(file instanceof File) || !file.size) throw new Error('Choose an Excel or CSV file.');
        await onImport(file);
      } else {
        await onCategory({ name: String(form.get('name')).trim(), code: String(form.get('code')).trim() });
      }
      onClose();
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not save changes.'); }
    finally { setBusy(false); }
  }

  const title = mode === 'add' ? 'Add asset' : mode === 'import' ? 'Import machines' : 'Add category';
  return <div className="owner-asset-dialog-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget && !busy) onClose(); }}>
    <section className="owner-asset-dialog" role="dialog" aria-modal="true" aria-labelledby="owner-asset-dialog-title">
      <header><div><span className="owner-asset-dialog-kicker">ASSETS</span><h2 id="owner-asset-dialog-title">{title}</h2></div><button ref={closeButton} type="button" aria-label="Close dialog" onClick={onClose} disabled={busy}>×</button></header>
      <p className="owner-asset-dialog-intro">{mode === 'add' ? 'Add a machine to a factory. Its QR label will be available in the asset list.' : mode === 'import' ? 'Upload your unitwise Excel workbook or a CSV file to add machines in one step.' : 'Create a category for organizing machines.'}</p>
      {error && <p role="alert" className="owner-asset-dialog-error">{error}</p>}
      <form onSubmit={(event) => void submit(event)}>
        {mode === 'add' && <>
          <label>Factory<select name="siteCode" required defaultValue=""><option value="" disabled>Select a factory</option>{sites.map((site) => <option key={site.id} value={site.code}>{site.name}</option>)}</select></label>
          <label>Machine name<input name="name" placeholder="e.g. CNC Lathe 04" required autoFocus /></label>
          <label>Description <small>Optional</small><textarea name="description" rows={3} placeholder="Machine details or location" /></label>
          <label>Category<select name="categoryId" defaultValue=""><option value="">No category</option>{categories.map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}</select></label>
        </>}
        {mode === 'import' && <>
          <div className="owner-asset-dialog-help">For a unitwise workbook, use tabs such as u-1 and u-2, machine names in column B, and codes in column D. The unit must match a factory. The older <code>site_code,name</code> CSV format also works.</div>
          <label>Excel or CSV file<input type="file" name="file" accept=".csv,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" required /></label>
        </>}
        {mode === 'category' && <><label>Category name<input name="name" required autoFocus /></label><label>Category code<input name="code" required /></label></>}
        <div className="owner-asset-dialog-actions"><button type="button" onClick={onClose} disabled={busy}>Cancel</button><button type="submit" disabled={busy}>{busy ? 'Please wait…' : mode === 'add' ? 'Add asset' : mode === 'import' ? 'Import machines' : 'Add category'}</button></div>
      </form>
    </section>
  </div>;
}
