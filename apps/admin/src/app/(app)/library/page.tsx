'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { Shell } from '@/components/shell';
import { useI18n } from '@/components/i18n-provider';
import { useGridLabels } from '@/components/grid-labels';
import {
  libraryApi,
  type Book,
  type BookLoan,
  type CheckoutInput,
  type CreateBookInput,
} from '@/lib/advanced';
import {
  Button,
  EmptyState,
  Field,
  Input,
  PageHeader,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  Select,
  type ColumnDef,
} from '@munaxa/ui';
import { LoanStatusBadge } from '@/components/domain';
import { DateValue } from '@/components/calendar/calendar';
import { SchoolGrid } from '@/components/school-grid';

export default function LibraryPage() {
  const { t } = useI18n();
  const labels = useGridLabels();
  const [books, setBooks] = useState<Book[]>([]);
  const [loans, setLoans] = useState<BookLoan[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState('catalogue');
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    try {
      const [b, l] = await Promise.all([libraryApi.books(), libraryApi.loans()]);
      setBooks(b);
      setLoans(l);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to load library');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const titleById = useMemo(() => {
    const map = new Map<string, string>();
    for (const b of books) map.set(b.id, b.title);
    return map;
  }, [books]);

  async function returnLoan(id: string) {
    try {
      await libraryApi.returnLoan(id);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Return failed');
    }
  }

  const bookColumns = useMemo<ColumnDef<Book>[]>(
    () => [
      {
        id: 'title',
        header: t('library.title'),
        value: (b) => b.title,
        sortable: true,
        rowHeader: true,
      },
      {
        id: 'author',
        header: t('library.author'),
        value: (b) => b.author ?? '',
        sortable: true,
        cell: (b) => b.author || '—',
      },
      {
        id: 'category',
        header: t('library.category'),
        value: (b) => b.category ?? '',
        sortable: true,
        cell: (b) => b.category || '—',
      },
      {
        id: 'available',
        // Sorts by copies on the shelf rather than by the "3/10" string.
        header: t('library.available'),
        value: (b) => b.copiesAvailable,
        sortable: true,
        align: 'end',
        cell: (b) => (
          <span className="font-mono text-xs">
            {b.copiesAvailable}/{b.copiesTotal}
          </span>
        ),
      },
    ],
    [t],
  );

  const loanColumns = useMemo<ColumnDef<BookLoan>[]>(
    () => [
      {
        id: 'book',
        header: t('library.book'),
        value: (l) => titleById.get(l.bookId) ?? '',
        sortable: true,
        rowHeader: true,
        cell: (l) => titleById.get(l.bookId) ?? '—',
      },
      {
        id: 'borrower',
        header: t('library.borrower'),
        value: (l) => l.borrowerName || l.studentId || '',
        sortable: true,
        cell: (l) => l.borrowerName || l.studentId || '—',
      },
      {
        id: 'due',
        header: t('library.due'),
        value: (l) => l.dueDate,
        sortable: true,
        cell: (l) => <span className="font-mono text-xs">{l.dueDate.slice(0, 10)}</span>,
      },
      {
        id: 'status',
        header: t('common.status'),
        value: (l) => l.status,
        sortable: true,
        cell: (l) => <LoanStatusBadge status={l.status} />,
      },
    ],
    [t, titleById],
  );

  if (loading) {
    return (
      <Shell>
        <p className="text-muted-foreground">{t('common.loading')}</p>
      </Shell>
    );
  }

  return (
    <Shell>
      <div className="mx-auto max-w-7xl space-y-6">
        <PageHeader title={t('nav.library')} description={t('library.pageHint')} />
        {error ? (
          <p className="text-sm text-destructive" role="alert">
            {error}
          </p>
        ) : null}
        {/* Folder tabs, each a table with its form at the side (owner's School look, 21 Dec 2026). */}
        <Tabs value={tab} onValueChange={setTab} className="school-tabs">
          <TabsList>
            <TabsTrigger value="catalogue">{t('library.catalogue')}</TabsTrigger>
            <TabsTrigger value="loans">{t('library.loans')}</TabsTrigger>
          </TabsList>
          <TabsContent value="catalogue" className="school-tabpanel">
            <div className="grid items-start gap-5 lg:grid-cols-[1fr_22rem]">
              <div className="min-w-0">
                <SchoolGrid
                  rows={books}
                  columns={bookColumns}
                  getRowId={(b) => b.id}
                  getRowLabel={(b) => b.title}
                  labels={labels}
                  aria-label={t('library.catalogue')}
                  emptyState={<EmptyState title={t('library.noBooks')} />}
                />
              </div>
              <section className="school-panel p-5">
                <h3 className="mb-4 text-[17px] font-semibold">{t('library.catalogueBook')}</h3>
                <CreateBook onDone={load} onError={setError} />
              </section>
            </div>
          </TabsContent>
          <TabsContent value="loans" className="school-tabpanel">
            <div className="grid items-start gap-5 lg:grid-cols-[1fr_22rem]">
              <div className="min-w-0">
                <SchoolGrid
                  rows={loans}
                  columns={loanColumns}
                  getRowId={(l) => l.id}
                  getRowLabel={(l) => titleById.get(l.bookId) ?? l.bookId}
                  labels={labels}
                  rowActionsWidth={96}
                  aria-label={t('library.loans')}
                  emptyState={<EmptyState title={t('library.noLoans')} />}
                  rowActions={(l) =>
                    l.status !== 'RETURNED' ? (
                      <Button variant="outline" size="sm" onClick={() => void returnLoan(l.id)}>
                        {t('library.return')}
                      </Button>
                    ) : null
                  }
                />
              </div>
              <section className="school-panel p-5">
                <h3 className="mb-4 text-[17px] font-semibold">{t('library.checkoutBook')}</h3>
                <Checkout books={books} onDone={load} onError={setError} />
              </section>
            </div>
          </TabsContent>
        </Tabs>
      </div>
    </Shell>
  );
}

function CreateBook({
  onDone,
  onError,
}: {
  onDone: () => Promise<void>;
  onError: (m: string) => void;
}) {
  const { t } = useI18n();
  const [form, setForm] = useState({ title: '', author: '', category: '', copiesTotal: '1' });
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const payload: CreateBookInput = {
        title: form.title,
        copiesTotal: Number(form.copiesTotal) || 1,
      };
      if (form.author) payload.author = form.author;
      if (form.category) payload.category = form.category;
      await libraryApi.createBook(payload);
      setForm({ title: '', author: '', category: '', copiesTotal: '1' });
      await onDone();
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Create failed');
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={(e) => void submit(e)} className="grid gap-2 sm:grid-cols-2">
      <Field className="sm:col-span-2" label={t('library.title')} htmlFor="book-title">
        <Input
          id="book-title"
          placeholder={t('library.title')}
          value={form.title}
          onChange={(e) => setForm({ ...form, title: e.target.value })}
          required
        />
      </Field>
      <Field label={t('library.author')} htmlFor="book-author">
        <Input
          id="book-author"
          placeholder={t('library.author')}
          value={form.author}
          onChange={(e) => setForm({ ...form, author: e.target.value })}
        />
      </Field>
      <Field label={t('library.category')} htmlFor="book-category">
        <Input
          id="book-category"
          placeholder={t('library.category')}
          value={form.category}
          onChange={(e) => setForm({ ...form, category: e.target.value })}
        />
      </Field>
      <Field label={t('library.copies')} htmlFor="book-copies">
        <Input
          id="book-copies"
          type="number"
          min={1}
          placeholder={t('library.copies')}
          value={form.copiesTotal}
          onChange={(e) => setForm({ ...form, copiesTotal: e.target.value })}
        />
      </Field>
      <Button type="submit" className="sm:col-span-2" disabled={busy}>
        {busy ? t('common.saving') : t('library.addBook')}
      </Button>
    </form>
  );
}

function Checkout({
  books,
  onDone,
  onError,
}: {
  books: Book[];
  onDone: () => Promise<void>;
  onError: (m: string) => void;
}) {
  const { t } = useI18n();
  const [bookId, setBookId] = useState('');
  const [borrowerName, setBorrowerName] = useState('');
  const [dueDate, setDueDate] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const payload: CheckoutInput = { bookId, dueDate };
      if (borrowerName) payload.borrowerName = borrowerName;
      await libraryApi.checkout(payload);
      setBookId('');
      setBorrowerName('');
      setDueDate('');
      await onDone();
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Checkout failed');
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={(e) => void submit(e)} className="grid gap-3">
      <Field label={t('library.book')} htmlFor="checkout-book">
        <Select
          id="checkout-book"
          value={bookId}
          onChange={(e) => setBookId(e.target.value)}
          required
        >
          <option value="" disabled>
            {t('library.selectBook')}
          </option>
          {books
            .filter((b) => b.copiesAvailable > 0)
            .map((b) => (
              <option key={b.id} value={b.id}>
                {b.title} ({b.copiesAvailable} {t('library.availableSuffix')})
              </option>
            ))}
        </Select>
      </Field>
      <Field label={t('library.borrowerName')} htmlFor="checkout-borrower">
        <Input
          id="checkout-borrower"
          placeholder={t('library.borrowerName')}
          value={borrowerName}
          onChange={(e) => setBorrowerName(e.target.value)}
          required
        />
      </Field>
      <Field label={t('library.due')} htmlFor="checkout-due">
        <DateValue
          value={dueDate}
          onChange={(value) => setDueDate(value)}
          id="checkout-due"
          required
        />
      </Field>
      <Button type="submit" disabled={busy}>
        {busy ? t('library.checkingOut') : t('library.checkout')}
      </Button>
    </form>
  );
}
