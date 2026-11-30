import { useEffect, useState, useCallback } from "react";
import { Link } from "react-router-dom";
import {
  listBlacklist,
  createBlacklistEntry,
  updateBlacklistEntry,
  deleteBlacklistEntry,
} from "../services/api";

// Stored as MRZ-style YYMMDD; same 00-68 -> 20xx, 69-99 -> 19xx pivot the
// ml-service's risk engine uses.
function dobToInput(yymmdd) {
  const yy = Number(yymmdd.slice(0, 2));
  const year = yy <= 68 ? 2000 + yy : 1900 + yy;
  return `${year}-${yymmdd.slice(2, 4)}-${yymmdd.slice(4, 6)}`;
}

const EMPTY = { surname: "", date_of_birth: "", reason: "" };
const errMsg = (err, fallback) => err.response?.data?.error || fallback;

export default function Blacklist() {
  const [data, setData] = useState({ entries: [], page: 1, pages: 1, total: 0 });
  const [page, setPage] = useState(1);
  const [query, setQuery] = useState("");
  const [search, setSearch] = useState("");
  const [form, setForm] = useState(EMPTY);
  const [editingId, setEditingId] = useState(null);
  const [error, setError] = useState(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const load = useCallback(() => {
    setLoading(true);
    listBlacklist(page, search)
      .then((d) => {
        setData(d);
        setError(null);
      })
      .catch((err) => setError(errMsg(err, "Could not load blacklist")))
      .finally(() => setLoading(false));
  }, [page, search]);

  useEffect(load, [load]);

  const resetForm = () => {
    setForm(EMPTY);
    setEditingId(null);
  };

  const submit = async (e) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      if (editingId) await updateBlacklistEntry(editingId, form);
      else await createBlacklistEntry(form);
      resetForm();
      load();
    } catch (err) {
      setError(errMsg(err, "Could not save entry"));
    } finally {
      setSaving(false);
    }
  };

  const startEdit = (entry) => {
    setEditingId(entry._id);
    setForm({
      surname: entry.surname,
      date_of_birth: dobToInput(entry.date_of_birth),
      reason: entry.reason || "",
    });
  };

  const remove = async (entry) => {
    if (!window.confirm(`Remove ${entry.surname} (${dobToInput(entry.date_of_birth)}) from the blacklist?`)) return;
    try {
      await deleteBlacklistEntry(entry._id);
      if (editingId === entry._id) resetForm();
      // step back a page if we just emptied the last one
      if (data.entries.length === 1 && page > 1) setPage(page - 1);
      else load();
    } catch (err) {
      setError(errMsg(err, "Could not delete entry"));
    }
  };

  const input = "w-full rounded-md border border-slate-300 px-3 py-2 text-sm focus:border-blue-500 focus:outline-none";

  return (
    <div className="min-h-screen bg-slate-100 p-6">
      <div className="mx-auto max-w-4xl space-y-6">
        <Link to="/" className="inline-block text-sm text-blue-600 hover:underline">
          ← Back to dashboard
        </Link>
        <h1 className="text-xl font-bold text-slate-900">Blacklist</h1>

        {error && <p className="rounded-md bg-red-50 p-3 text-sm text-red-700 ring-1 ring-red-200">{error}</p>}

        <form onSubmit={submit} className="grid grid-cols-1 gap-3 rounded-xl bg-white p-4 shadow-sm ring-1 ring-slate-200 sm:grid-cols-4">
          <label className="text-xs font-medium text-slate-600">
            Surname
            <input required maxLength={100} className={input} value={form.surname}
              onChange={(e) => setForm({ ...form, surname: e.target.value })} />
          </label>
          <label className="text-xs font-medium text-slate-600">
            Date of birth
            <input required type="date" className={input} value={form.date_of_birth}
              onChange={(e) => setForm({ ...form, date_of_birth: e.target.value })} />
          </label>
          <label className="text-xs font-medium text-slate-600">
            Reason
            <input maxLength={500} className={input} value={form.reason}
              onChange={(e) => setForm({ ...form, reason: e.target.value })} />
          </label>
          <div className="flex items-end gap-2">
            <button disabled={saving} className="rounded-md bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-50">
              {editingId ? "Save" : "Add"}
            </button>
            {editingId && (
              <button type="button" onClick={resetForm} className="px-2 py-2 text-sm text-slate-500 hover:text-slate-800">
                Cancel
              </button>
            )}
          </div>
        </form>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            setPage(1);
            setSearch(query.trim());
          }}
          className="flex gap-2"
        >
          <input placeholder="Search surname prefix…" className={input} value={query} onChange={(e) => setQuery(e.target.value)} />
          <button className="rounded-md bg-white px-4 py-2 text-sm ring-1 ring-slate-300 hover:bg-slate-50">Search</button>
        </form>

        <div className="overflow-hidden rounded-xl bg-white shadow-sm ring-1 ring-slate-200">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 text-left text-xs font-medium uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-4 py-3">Surname</th>
                <th className="px-4 py-3">Date of birth</th>
                <th className="px-4 py-3">Reason</th>
                <th className="px-4 py-3" />
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading && (
                <tr><td colSpan={4} className="px-4 py-6 text-center text-slate-500">Loading…</td></tr>
              )}
              {!loading && data.entries.length === 0 && (
                <tr><td colSpan={4} className="px-4 py-6 text-center text-slate-500">No entries.</td></tr>
              )}
              {!loading && data.entries.map((e) => (
                <tr key={e._id} className="hover:bg-slate-50">
                  <td className="px-4 py-3 font-medium text-slate-800">{e.surname}</td>
                  <td className="px-4 py-3 text-slate-600">{dobToInput(e.date_of_birth)}</td>
                  <td className="px-4 py-3 text-slate-600">{e.reason || "—"}</td>
                  <td className="space-x-3 px-4 py-3 text-right">
                    <button onClick={() => startEdit(e)} className="text-blue-600 hover:underline">Edit</button>
                    <button onClick={() => remove(e)} className="text-red-600 hover:underline">Delete</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="flex items-center justify-between text-sm text-slate-600">
          <span>{data.total} entries</span>
          <div className="space-x-2">
            <button disabled={page <= 1} onClick={() => setPage(page - 1)} className="rounded px-3 py-1 ring-1 ring-slate-300 disabled:opacity-40">Prev</button>
            <span>Page {data.page} of {Math.max(1, data.pages)}</span>
            <button disabled={page >= data.pages} onClick={() => setPage(page + 1)} className="rounded px-3 py-1 ring-1 ring-slate-300 disabled:opacity-40">Next</button>
          </div>
        </div>
      </div>
    </div>
  );
}
