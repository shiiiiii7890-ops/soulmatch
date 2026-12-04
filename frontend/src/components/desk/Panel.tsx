import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowRightLeft, Download, Loader2, Lock, LogOut, Search, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Logo } from "@/components/Logo";
import { PaymentBadge } from "@/components/common";
import { ProfileBlock } from "@/components/admin/Profile";
import { SimpleSelect, toOpts } from "@/components/SimpleSelect";
import { apiDelete, apiGet, apiPost, apiPut, errMsg } from "@/lib/api";
import { GENDERS, PAYMENT_LABEL, fmtDate, fmtDateTime } from "@/lib/options";
import { queryClient } from "@/lib/queryClient";
import type { AdminOut, Application, OkOut } from "@/lib/types";
import { cn } from "@/lib/utils";

interface Routing { enabled: boolean; genders: string[] }
interface Moved { moved: number }
interface Wiped { deleted_entries: number; deleted_files: number }

const PAY_OPTS = Object.entries(PAYMENT_LABEL).map(([value, label]) => ({ value, label }));

function Thumb({ slug, a, size }: { slug: string; a: Application; size: number }) {
  const initials = a.full_name.split(" ").map((p) => p[0]).slice(0, 2).join("").toUpperCase();
  return a.photo_id ? (
    <img src={`/api/${slug}/files/${a.photo_id}`} alt="" style={{ width: size, height: size }} className="shrink-0 rounded-full object-cover ring-2 ring-white" />
  ) : (
    <span style={{ width: size, height: size }} className="inline-flex shrink-0 items-center justify-center rounded-full bg-blush-card font-display text-wine ring-2 ring-white">{initials}</span>
  );
}

// ---------------------------------------------------------------- sign-in
function SignIn({ slug, onDone }: { slug: string; onDone: () => void }) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const m = useMutation({
    mutationFn: () => apiPost<AdminOut>(`/${slug}/login`, { email: email.trim(), password }),
    onSuccess: () => { queryClient.clear(); onDone(); },
    onError: (e) => toast.error(errMsg(e, "Login failed")),
  });
  return (
    <div className="flex min-h-screen items-center justify-center bg-ivory p-6">
      <form className="w-full max-w-sm space-y-5" onSubmit={(e) => { e.preventDefault(); m.mutate(); }}>
        <Logo />
        <h1 className="text-3xl tracking-tight text-wine-deep">Sign in</h1>
        <div className="space-y-1.5">
          <Label htmlFor="dk-email">Email</Label>
          <Input id="dk-email" type="email" autoComplete="username" className="h-11 bg-white" value={email} onChange={(e) => setEmail(e.target.value)} />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="dk-pw">Password</Label>
          <Input id="dk-pw" type="password" autoComplete="current-password" className="h-11 bg-white" value={password} onChange={(e) => setPassword(e.target.value)} />
        </div>
        <Button type="submit" className="h-12 w-full rounded-full" disabled={!email || !password || m.isPending}>
          {m.isPending ? <Loader2 className="size-4 animate-spin" /> : <Lock className="size-4" />} Sign in
        </Button>
      </form>
    </div>
  );
}

// ---------------------------------------------------------------- entry sheet
function EntrySheet({ slug, appId, onClose, onChanged }: { slug: string; appId: string | null; onClose: () => void; onChanged: () => void }) {
  const [note, setNote] = useState("");
  const [confirmDel, setConfirmDel] = useState(false);
  const q = useQuery({ queryKey: ["dk-entry", appId], queryFn: () => apiGet<Application>(`/${slug}/entries/${appId}`), enabled: !!appId });
  const a = q.data;
  const review = useMutation({
    mutationFn: (status: "verified" | "rejected") => apiPost<Application>(`/${slug}/entries/${appId}/payment`, { status, note }),
    onSuccess: (r) => { toast.success(r.payment.status === "verified" ? "Payment verified" : "Payment rejected"); setNote(""); onChanged(); },
    onError: (e) => toast.error(errMsg(e)),
  });
  const shift = useMutation({
    mutationFn: () => apiPost<Moved>(`/${slug}/entries/shift`, { ids: [appId] }),
    onSuccess: () => { toast.success("Shifted to Login 1"); onClose(); onChanged(); },
    onError: (e) => toast.error(errMsg(e)),
  });
  const del = useMutation({
    mutationFn: () => apiDelete<OkOut>(`/${slug}/entries/${appId}`),
    onSuccess: () => { toast.success("Entry deleted"); setConfirmDel(false); onClose(); onChanged(); },
    onError: (e) => toast.error(errMsg(e)),
  });
  const img = (id: string) => `/api/${slug}/files/${id}`;

  return (
    <Sheet open={!!appId} onOpenChange={(o) => !o && onClose()}>
      <SheetContent side="right" className="w-full overflow-y-auto bg-white p-0 data-[side=right]:sm:max-w-xl">
        <SheetTitle className="sr-only">Entry details</SheetTitle>
        {!a ? (
          <div className="flex h-60 items-center justify-center"><Loader2 className="size-6 animate-spin text-wine" /></div>
        ) : (
          <div className="space-y-6 p-6">
            <div className="flex items-start gap-4">
              {a.photo_id ? <a href={img(a.photo_id)} target="_blank" rel="noreferrer"><img src={img(a.photo_id)} alt={a.full_name} className="h-28 w-24 rounded-2xl object-cover" /></a> : <Thumb slug={slug} a={a} size={96} />}
              <div className="min-w-0 flex-1">
                <p className="font-mono text-xs text-ink-muted">{a.app_code}</p>
                <h2 className="text-2xl text-wine-deep">{a.full_name}</h2>
                <div className="mt-2"><PaymentBadge status={a.payment.status} /></div>
                <p className="mt-2 text-xs text-ink-muted">Submitted {fmtDateTime(a.created_at)}</p>
              </div>
            </div>
            <Button className="rounded-full" disabled={shift.isPending} onClick={() => shift.mutate()} data-testid="shift-one">
              {shift.isPending ? <Loader2 className="size-4 animate-spin" /> : <ArrowRightLeft className="size-4" />} Shift to Login 1
            </Button>

            <section className="space-y-3 rounded-2xl border border-sand p-4">
              <div className="flex items-center justify-between"><h3 className="font-sans font-semibold text-ink">Payment</h3><PaymentBadge status={a.payment.status} /></div>
              <div className="flex gap-4">
                {a.payment.screenshot_id ? (
                  <a href={img(a.payment.screenshot_id)} target="_blank" rel="noreferrer"><img src={img(a.payment.screenshot_id)} alt="Payment screenshot" className="h-40 w-28 rounded-xl border border-sand object-cover" /></a>
                ) : <div className="flex h-40 w-28 items-center justify-center rounded-xl bg-muted text-center text-[11px] text-ink-muted">No screenshot</div>}
                <dl className="space-y-2 text-sm">
                  <div><dt className="text-[11px] text-ink-muted">UTR</dt><dd className="font-mono font-semibold">{a.payment.utr || "—"}</dd></div>
                  <div><dt className="text-[11px] text-ink-muted">Submitted</dt><dd>{fmtDateTime(a.payment.submitted_at)}</dd></div>
                  {a.payment.note && <div><dt className="text-[11px] text-ink-muted">Note</dt><dd>{a.payment.note}</dd></div>}
                </dl>
              </div>
              <Input placeholder="Note (optional)" value={note} onChange={(e) => setNote(e.target.value)} />
              <div className="flex gap-2">
                <Button size="sm" className="rounded-full bg-ok hover:bg-ok/90" disabled={review.isPending || a.payment.status === "verified"} onClick={() => review.mutate("verified")}>Verify payment</Button>
                <Button size="sm" variant="outline" className="rounded-full border-bad text-bad" disabled={review.isPending || a.payment.status === "rejected"} onClick={() => review.mutate("rejected")}>Reject</Button>
              </div>
            </section>

            <ProfileBlock a={a} />

            <div className="border-t border-sand pt-4">
              {confirmDel ? (
                <div className="flex flex-wrap items-center gap-2 rounded-xl bg-[#FBE4E8] p-3 text-sm text-bad">
                  Delete this entry permanently?
                  <Button size="sm" variant="destructive" onClick={() => del.mutate()} disabled={del.isPending}>Delete</Button>
                  <Button size="sm" variant="ghost" onClick={() => setConfirmDel(false)}>Cancel</Button>
                </div>
              ) : (
                <Button size="sm" variant="ghost" className="text-bad" onClick={() => setConfirmDel(true)}><Trash2 className="size-3.5" /> Delete entry</Button>
              )}
            </div>
          </div>
        )}
      </SheetContent>
    </Sheet>
  );
}

// ---------------------------------------------------------------- which entries land in this folder
function RoutingCard({ slug }: { slug: string }) {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["dk-routing"], queryFn: () => apiGet<Routing>(`/${slug}/routing`) });
  const [draft, setDraft] = useState<Routing | null>(null);
  const cur = draft ?? q.data ?? null;
  const save = useMutation({
    mutationFn: (r: Routing) => apiPut<Routing>(`/${slug}/routing`, r),
    onSuccess: (r) => { qc.setQueryData(["dk-routing"], r); setDraft(null); toast.success("Saved — applies to new entries from now on"); },
    onError: (e) => toast.error(errMsg(e)),
  });
  if (!cur) return null;
  const toggle = (g: string) => setDraft({ ...cur, genders: cur.genders.includes(g) ? cur.genders.filter((x) => x !== g) : [...cur.genders, g] });
  return (
    <div className="space-y-3 rounded-2xl border border-sand bg-white p-5">
      <p className="font-semibold text-ink">Which new entries come to this folder</p>
      <label className="flex items-center gap-2 text-sm text-ink">
        <input type="checkbox" className="size-4 accent-[#4A1224]" checked={cur.enabled} onChange={(e) => setDraft({ ...cur, enabled: e.target.checked })} /> Route new entries here
      </label>
      <div className="flex flex-wrap gap-4 text-sm text-ink">
        {GENDERS.map((g) => (
          <label key={g} className={cn("flex items-center gap-2", !cur.enabled && "opacity-50")}>
            <input type="checkbox" className="size-4 accent-[#4A1224]" disabled={!cur.enabled} checked={cur.genders.includes(g)} onChange={() => toggle(g)} /> {g}
          </label>
        ))}
      </div>
      <p className="text-xs text-ink-muted">Anything not ticked goes to Login 1 as usual. Entries already here stay until you shift them.</p>
      <Button size="sm" className="rounded-full" disabled={!draft || save.isPending} onClick={() => draft && save.mutate(draft)}>Save</Button>
    </div>
  );
}

// ---------------------------------------------------------------- main view
function Home({ slug }: { slug: string }) {
  const qc = useQueryClient();
  const [q, setQ] = useState("");
  const [gender, setGender] = useState("");
  const [payment, setPayment] = useState("");
  const [openId, setOpenId] = useState<string | null>(null);
  const [picked, setPicked] = useState<string[]>([]);
  const [wipe, setWipe] = useState("");
  const qs = useMemo(() => {
    const p = new URLSearchParams();
    if (q.trim()) p.set("q", q.trim());
    if (gender) p.set("gender", gender);
    if (payment) p.set("payment_status", payment);
    return p.toString();
  }, [q, gender, payment]);
  const list = useQuery({ queryKey: ["dk-list", qs], queryFn: () => apiGet<Application[]>(`/${slug}/entries?${qs}`) });
  const rows = list.data ?? [];
  const refresh = () => { qc.invalidateQueries({ queryKey: ["dk-list"] }); qc.invalidateQueries({ queryKey: ["dk-entry"] }); setPicked([]); };

  const shift = useMutation({
    mutationFn: () => apiPost<Moved>(`/${slug}/entries/shift`, { ids: picked }),
    onSuccess: (r) => { toast.success(`${r.moved} shifted to Login 1`); refresh(); },
    onError: (e) => toast.error(errMsg(e)),
  });
  const wipeAll = useMutation({
    mutationFn: () => apiPost<Wiped>(`/${slug}/end-round`, { confirm: "DELETE" }),
    onSuccess: (r) => { toast.success(`Deleted ${r.deleted_entries} entries`); setWipe(""); refresh(); },
    onError: (e) => toast.error(errMsg(e)),
  });
  const logout = async () => {
    try { await apiPost(`/${slug}/logout`); } finally { queryClient.clear(); window.location.assign("/"); }
  };
  const allPicked = rows.length > 0 && rows.every((r) => picked.includes(r.id));

  return (
    <div className="min-h-screen bg-ivory">
      <header className="sticky top-0 z-30 bg-wine-night text-ivory">
        <div className="mx-auto flex max-w-[1500px] items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <div className="flex items-center gap-3"><Logo light className="text-xl" /><span className="rounded-full bg-white/10 px-3 py-1 text-xs text-[#D6C1CA]">Folder 2</span></div>
          <button onClick={logout} className="flex items-center gap-2 text-sm text-[#C2AAB4] hover:text-ivory"><LogOut className="size-4" /> Log out</button>
        </div>
      </header>
      <main className="mx-auto max-w-[1500px] space-y-5 p-4 sm:p-6">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <h1 className="text-3xl tracking-tight text-wine-deep">Entries{list.data ? ` (${rows.length})` : ""}</h1>
          <div className="flex flex-wrap items-center gap-2">
            <Button className="rounded-full" disabled={!picked.length || shift.isPending} onClick={() => { if (window.confirm(`Shift ${picked.length} selected entr${picked.length > 1 ? "ies" : "y"} to Login 1?`)) shift.mutate(); }} data-testid="shift-selected">
              {shift.isPending ? <Loader2 className="size-4 animate-spin" /> : <ArrowRightLeft className="size-4" />} Shift {picked.length || ""} to Login 1
            </Button>
            <a href={`/api/${slug}/entries/export?${qs}`} className={cn(buttonVariants({ variant: "outline" }), "rounded-full")}><Download className="size-4" /> CSV</a>
          </div>
        </div>

        <div className="grid gap-2 rounded-2xl border border-sand bg-white p-3 sm:grid-cols-[2fr_1fr_1fr]">
          <div className="relative">
            <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-ink-muted" />
            <Input className="h-10 pl-9" placeholder="Search name, email, mobile or ID" value={q} onChange={(e) => setQ(e.target.value)} />
          </div>
          <SimpleSelect value={gender} onChange={setGender} placeholder="Any gender" options={toOpts(GENDERS)} testId="dk-filter-gender" />
          <SimpleSelect value={payment} onChange={setPayment} placeholder="Any payment" options={PAY_OPTS} testId="dk-filter-payment" />
        </div>

        <div className="overflow-hidden rounded-2xl border border-sand bg-white">
          <Table>
            <TableHeader>
              <TableRow className="bg-ivory">
                <TableHead className="w-10"><input type="checkbox" aria-label="Select all" className="size-4 accent-[#4A1224]" checked={allPicked} onChange={(e) => setPicked(e.target.checked ? rows.map((r) => r.id) : [])} /></TableHead>
                <TableHead>Name</TableHead><TableHead>ID</TableHead><TableHead>Age / Gender</TableHead>
                <TableHead className="hidden md:table-cell">College</TableHead><TableHead>Payment</TableHead><TableHead className="hidden lg:table-cell">Submitted</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((a) => (
                <TableRow key={a.id} className="cursor-pointer transition-colors hover:bg-blush/60" onClick={() => setOpenId(a.id)}>
                  <TableCell onClick={(e) => e.stopPropagation()}>
                    <input type="checkbox" aria-label={`Select ${a.full_name}`} className="size-4 accent-[#4A1224]" checked={picked.includes(a.id)} onChange={(e) => setPicked(e.target.checked ? [...picked, a.id] : picked.filter((x) => x !== a.id))} />
                  </TableCell>
                  <TableCell>
                    <div className="flex items-center gap-3">
                      <Thumb slug={slug} a={a} size={36} />
                      <div className="min-w-0"><p className="truncate font-semibold text-ink">{a.full_name}</p><p className="truncate text-xs text-ink-muted">{a.email}</p></div>
                    </div>
                  </TableCell>
                  <TableCell className="font-mono text-xs">{a.app_code}</TableCell>
                  <TableCell className="text-sm">{a.age} · {a.gender}</TableCell>
                  <TableCell className="hidden max-w-40 truncate text-sm md:table-cell">{a.college}</TableCell>
                  <TableCell><PaymentBadge status={a.payment.status} /></TableCell>
                  <TableCell className="hidden text-xs text-ink-muted lg:table-cell">{fmtDate(a.created_at)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          {list.isLoading && <div className="flex justify-center py-10"><Loader2 className="size-5 animate-spin text-wine" /></div>}
          {list.data && rows.length === 0 && <p className="py-12 text-center text-sm text-ink-muted">No entries in this folder.</p>}
        </div>

        <RoutingCard slug={slug} />

        <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-bad/30 bg-[#FDF3F5] p-5">
          <div><p className="font-semibold text-bad">Delete everything in this folder</p><p className="mt-1 text-sm text-ink-muted">Permanently removes every entry here with its photo and payment screenshot. Type DELETE to enable.</p></div>
          <div className="flex items-center gap-2">
            <Input className="h-10 w-28 bg-white" placeholder="DELETE" value={wipe} onChange={(e) => setWipe(e.target.value)} />
            <Button variant="destructive" className="rounded-full" disabled={wipe !== "DELETE" || wipeAll.isPending} onClick={() => wipeAll.mutate()}><Trash2 className="size-4" /> Delete all</Button>
          </div>
        </div>
      </main>
      <EntrySheet slug={slug} appId={openId} onClose={() => setOpenId(null)} onChanged={refresh} />
    </div>
  );
}

export default function Panel({ slug }: { slug: string }) {
  const me = useQuery({ queryKey: ["dk-me"], queryFn: () => apiGet<AdminOut>(`/${slug}/me`), retry: false });
  if (me.isLoading) return <div className="flex min-h-screen items-center justify-center bg-ivory"><Loader2 className="size-6 animate-spin text-wine" /></div>;
  if (!me.data) return <SignIn slug={slug} onDone={() => me.refetch()} />;
  return <Home slug={slug} />;
}
