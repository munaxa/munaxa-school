'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { Shell } from '@/components/shell';
import { useI18n } from '@/components/i18n-provider';
import { useGridLabels } from '@/components/grid-labels';
import {
  INVENTORY_TXN_TYPES,
  inventoryApi,
  type CreateItemInput,
  type InventoryItem,
  type InventoryTransaction,
  type InventoryTxnType,
  type RecordTxnInput,
} from '@/lib/advanced';
import {
  Badge,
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
import { SchoolGrid } from '@/components/school-grid';

export default function InventoryPage() {
  const { t } = useI18n();
  const labels = useGridLabels();
  const [items, setItems] = useState<InventoryItem[]>([]);
  const [txns, setTxns] = useState<InventoryTransaction[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState('items');
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    try {
      const [i, tx] = await Promise.all([inventoryApi.items(), inventoryApi.transactions()]);
      setItems(i);
      setTxns(tx);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to load inventory');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const nameById = useMemo(() => {
    const map = new Map<string, string>();
    for (const i of items) map.set(i.id, i.name);
    return map;
  }, [items]);

  const itemColumns = useMemo<ColumnDef<InventoryItem>[]>(
    () => [
      {
        id: 'name',
        header: t('inventory.name'),
        value: (i) => i.name,
        sortable: true,
        rowHeader: true,
      },
      {
        id: 'sku',
        header: t('inventory.sku'),
        value: (i) => i.sku ?? '',
        sortable: true,
        cell: (i) => (
          <span className="font-mono text-xs text-muted-foreground">{i.sku || '—'}</span>
        ),
      },
      {
        id: 'category',
        header: t('inventory.category'),
        value: (i) => i.category ?? '',
        sortable: true,
        cell: (i) => i.category || '—',
      },
      {
        id: 'location',
        header: t('inventory.location'),
        value: (i) => i.location ?? '',
        sortable: true,
        cell: (i) => i.location || '—',
      },
      {
        id: 'onHand',
        header: t('inventory.onHand'),
        // Sorts by the number, not by the rendered "12 boxes · Low" — quantity is the fact.
        value: (i) => i.quantity,
        sortable: true,
        align: 'end',
        cell: (i) => (
          <>
            <span className="font-mono text-xs">
              {i.quantity}
              {i.unit ? ` ${i.unit}` : ''}
            </span>{' '}
            {i.reorderLevel != null && i.quantity <= i.reorderLevel ? (
              <Badge tone="warning">{t('inventory.low')}</Badge>
            ) : null}
          </>
        ),
      },
    ],
    [t],
  );

  const txnColumns = useMemo<ColumnDef<InventoryTransaction>[]>(
    () => [
      {
        id: 'item',
        header: t('inventory.item'),
        value: (tx) => nameById.get(tx.itemId) ?? '',
        sortable: true,
        rowHeader: true,
        cell: (tx) => nameById.get(tx.itemId) ?? '—',
      },
      {
        id: 'type',
        header: t('inventory.type'),
        value: (tx) => tx.type,
        sortable: true,
        cell: (tx) => (
          <Badge tone={tx.type === 'IN' ? 'success' : tx.type === 'OUT' ? 'danger' : 'muted'}>
            {tx.type}
          </Badge>
        ),
      },
      {
        id: 'reason',
        header: t('inventory.reason'),
        value: (tx) => tx.reason ?? '',
        sortable: true,
        cell: (tx) => tx.reason || '—',
      },
      {
        id: 'date',
        header: t('inventory.date'),
        value: (tx) => tx.createdAt,
        sortable: true,
        cell: (tx) => <span className="font-mono text-xs">{tx.createdAt.slice(0, 10)}</span>,
      },
      {
        id: 'qty',
        header: t('inventory.qty'),
        value: (tx) => tx.quantity,
        sortable: true,
        align: 'end',
        cell: (tx) => <span className="font-mono text-xs">{tx.quantity}</span>,
      },
    ],
    [t, nameById],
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
        <PageHeader title={t('nav.inventory')} description={t('inventory.pageHint')} />
        {error ? (
          <p className="text-sm text-destructive" role="alert">
            {error}
          </p>
        ) : null}
        {/* Folder tabs, each a table with its form at the side (owner's School look, 21 Dec 2026). */}
        <Tabs value={tab} onValueChange={setTab} className="school-tabs">
          <TabsList>
            <TabsTrigger value="items">{t('inventory.items')}</TabsTrigger>
            <TabsTrigger value="movements">{t('inventory.recentMovements')}</TabsTrigger>
          </TabsList>
          <TabsContent value="items" className="school-tabpanel">
            <div className="grid items-start gap-5 lg:grid-cols-[1fr_22rem]">
              <div className="min-w-0">
                <SchoolGrid
                  rows={items}
                  columns={itemColumns}
                  getRowId={(i) => i.id}
                  getRowLabel={(i) => i.name}
                  labels={labels}
                  aria-label={t('inventory.items')}
                  emptyState={<EmptyState title={t('inventory.noItems')} />}
                />
              </div>
              <section className="school-panel p-5">
                <h3 className="mb-4 text-[17px] font-semibold">{t('inventory.addItem')}</h3>
                <CreateItem onDone={load} onError={setError} />
              </section>
            </div>
          </TabsContent>
          <TabsContent value="movements" className="school-tabpanel">
            <div className="grid items-start gap-5 lg:grid-cols-[1fr_22rem]">
              <div className="min-w-0">
                <SchoolGrid
                  rows={txns}
                  columns={txnColumns}
                  getRowId={(tx) => tx.id}
                  getRowLabel={(tx) => nameById.get(tx.itemId) ?? tx.itemId}
                  labels={labels}
                  aria-label={t('inventory.recentMovements')}
                  emptyState={<EmptyState title={t('inventory.noMovements')} />}
                />
              </div>
              <section className="school-panel p-5">
                <h3 className="mb-4 text-[17px] font-semibold">{t('inventory.recordMovement')}</h3>
                <RecordTxn items={items} onDone={load} onError={setError} />
              </section>
            </div>
          </TabsContent>
        </Tabs>
      </div>
    </Shell>
  );
}

function CreateItem({
  onDone,
  onError,
}: {
  onDone: () => Promise<void>;
  onError: (m: string) => void;
}) {
  const { t } = useI18n();
  const [form, setForm] = useState({
    name: '',
    sku: '',
    category: '',
    unit: '',
    quantity: '0',
    reorderLevel: '',
    location: '',
  });
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const payload: CreateItemInput = { name: form.name, quantity: Number(form.quantity) || 0 };
      if (form.sku) payload.sku = form.sku;
      if (form.category) payload.category = form.category;
      if (form.unit) payload.unit = form.unit;
      if (form.reorderLevel) payload.reorderLevel = Number(form.reorderLevel);
      if (form.location) payload.location = form.location;
      await inventoryApi.createItem(payload);
      setForm({
        name: '',
        sku: '',
        category: '',
        unit: '',
        quantity: '0',
        reorderLevel: '',
        location: '',
      });
      await onDone();
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Create failed');
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={(e) => void submit(e)} className="grid gap-2 sm:grid-cols-2">
      <Field className="sm:col-span-2" label={t('inventory.itemName')} htmlFor="inv-item-name">
        <Input
          id="inv-item-name"
          placeholder={t('inventory.itemName')}
          value={form.name}
          onChange={(e) => setForm({ ...form, name: e.target.value })}
          required
        />
      </Field>
      <Field label={t('inventory.sku')} htmlFor="inv-item-sku">
        <Input
          id="inv-item-sku"
          placeholder={t('inventory.sku')}
          value={form.sku}
          onChange={(e) => setForm({ ...form, sku: e.target.value })}
        />
      </Field>
      <Field label={t('inventory.category')} htmlFor="inv-item-category">
        <Input
          id="inv-item-category"
          placeholder={t('inventory.category')}
          value={form.category}
          onChange={(e) => setForm({ ...form, category: e.target.value })}
        />
      </Field>
      <Field label={t('inventory.unitPlaceholder')} htmlFor="inv-item-unit">
        <Input
          id="inv-item-unit"
          placeholder={t('inventory.unitPlaceholder')}
          value={form.unit}
          onChange={(e) => setForm({ ...form, unit: e.target.value })}
        />
      </Field>
      <Field label={t('inventory.location')} htmlFor="inv-item-location">
        <Input
          id="inv-item-location"
          placeholder={t('inventory.location')}
          value={form.location}
          onChange={(e) => setForm({ ...form, location: e.target.value })}
        />
      </Field>
      <Field label={t('inventory.startingQuantity')} htmlFor="inv-item-quantity">
        <Input
          id="inv-item-quantity"
          type="number"
          min={0}
          placeholder={t('inventory.startingQuantity')}
          value={form.quantity}
          onChange={(e) => setForm({ ...form, quantity: e.target.value })}
        />
      </Field>
      <Field label={t('inventory.reorderLevel')} htmlFor="inv-item-reorder">
        <Input
          id="inv-item-reorder"
          type="number"
          min={0}
          placeholder={t('inventory.reorderLevel')}
          value={form.reorderLevel}
          onChange={(e) => setForm({ ...form, reorderLevel: e.target.value })}
        />
      </Field>
      <Button type="submit" className="sm:col-span-2" disabled={busy}>
        {busy ? t('common.saving') : t('inventory.addItemBtn')}
      </Button>
    </form>
  );
}

function RecordTxn({
  items,
  onDone,
  onError,
}: {
  items: InventoryItem[];
  onDone: () => Promise<void>;
  onError: (m: string) => void;
}) {
  const { t } = useI18n();
  const [itemId, setItemId] = useState('');
  const [type, setType] = useState<InventoryTxnType>('IN');
  const [quantity, setQuantity] = useState('1');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const payload: RecordTxnInput = { itemId, type, quantity: Number(quantity) || 0 };
      if (reason) payload.reason = reason;
      await inventoryApi.recordTransaction(payload);
      setItemId('');
      setQuantity('1');
      setReason('');
      await onDone();
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Record failed');
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={(e) => void submit(e)} className="grid gap-2 sm:grid-cols-2">
      <Select
        className="sm:col-span-2"
        value={itemId}
        onChange={(e) => setItemId(e.target.value)}
        required
      >
        <option value="" disabled>
          {t('inventory.selectItem')}
        </option>
        {items.map((i) => (
          <option key={i.id} value={i.id}>
            {i.name} ({i.quantity}
            {i.unit ? ` ${i.unit}` : ''})
          </option>
        ))}
      </Select>
      <Select value={type} onChange={(e) => setType(e.target.value as InventoryTxnType)}>
        {INVENTORY_TXN_TYPES.map((tp) => (
          <option key={tp} value={tp}>
            {tp}
          </option>
        ))}
      </Select>
      <Input
        type="number"
        min={0}
        placeholder={t('inventory.quantity')}
        value={quantity}
        onChange={(e) => setQuantity(e.target.value)}
        required
      />
      <Input
        className="sm:col-span-2"
        placeholder={t('inventory.reason')}
        value={reason}
        onChange={(e) => setReason(e.target.value)}
      />
      <Button type="submit" className="sm:col-span-2" disabled={busy}>
        {busy ? t('common.recording') : t('inventory.recordMovementBtn')}
      </Button>
    </form>
  );
}
