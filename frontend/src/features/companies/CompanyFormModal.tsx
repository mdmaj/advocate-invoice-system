import { useEffect, useState, type FormEvent } from 'react'
import type { Advocate, Company, CompanyPayload } from '@advocatedesk/shared'
import { companyService } from '../../services/companyService'
import { errorMessage } from '../../services/api'
import { COMPANY_TEMPLATE_OPTIONS } from '@advocatedesk/shared'
import { Modal } from '../../components/ui/Modal'
import { Button } from '../../components/ui/Button'
import { FormField, InlineNotice } from '../../components/ui/Feedback'

const emptyForm: CompanyPayload = {
  name: '',
  shortName: '',
  category: '',
  address: '',
  contactDetails: '',
  gstin: '',
  advocateIds: [],
  templateKey: 'standard',
}

export default function CompanyFormModal({
  open,
  company,
  advocates,
  onClose,
  onSaved,
}: {
  open: boolean
  company: Company | null
  advocates: Advocate[]
  onClose: () => void
  onSaved: (company: Company) => void
}) {
  const [form, setForm] = useState<CompanyPayload>(emptyForm)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!open) return
    setError(null)
    setForm(
      company
        ? {
            name: company.name,
            shortName: company.shortName,
            category: company.category,
            address: company.address,
            contactDetails: company.contactDetails,
            gstin: company.gstin,
            advocateIds: company.advocates.map((advocate) => advocate.id),
            templateKey: company.templateKey,
          }
        : emptyForm,
    )
  }, [open, company])

  function toggleAdvocate(id: number) {
    setForm((previous) => ({
      ...previous,
      advocateIds: previous.advocateIds.includes(id)
        ? previous.advocateIds.filter((item) => item !== id)
        : [...previous.advocateIds, id],
    }))
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!form.name.trim() || !form.shortName.trim()) {
      setError('Company name and short name are required.')
      return
    }
    setSaving(true)
    setError(null)
    try {
      const saved = company
        ? await companyService.update(company.id, form)
        : await companyService.create(form)
      onSaved(saved)
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setSaving(false)
    }
  }

  const templateOptions = COMPANY_TEMPLATE_OPTIONS.some((option) => option.key === form.templateKey)
    ? COMPANY_TEMPLATE_OPTIONS
    : [
        ...COMPANY_TEMPLATE_OPTIONS,
        {
          key: form.templateKey,
          label: `${company?.templates[0]?.templateName ?? form.templateKey} (custom)`,
          description: 'Existing company-specific template.',
          format: 'classic' as const,
          variant: 'standard' as const,
        },
      ]

  return (
    <Modal
      open={open}
      onClose={saving ? () => undefined : onClose}
      title={company ? 'Edit Company' : 'Add New Company'}
      subtitle="Enter company information, assign advocates and choose the invoice template."
      size="lg"
      footer={null}
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        {error && <InlineNotice tone="danger">{error}</InlineNotice>}

        <div className="grid gap-4 sm:grid-cols-2">
          <FormField label="Company Full Name" required>
            <input
              required
              value={form.name}
              onChange={(event) => setForm({ ...form, name: event.target.value })}
              placeholder="e.g. AU Small Finance Bank Ltd."
              className="form-input"
            />
          </FormField>
          <FormField label="Short Name" required hint="Shown in lists and invoices.">
            <input
              required
              value={form.shortName}
              onChange={(event) => setForm({ ...form, shortName: event.target.value })}
              placeholder="e.g. AU Bank"
              className="form-input"
            />
          </FormField>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <FormField label="Category">
            <input
              value={form.category}
              onChange={(event) => setForm({ ...form, category: event.target.value })}
              placeholder="e.g. Small Finance Bank, NBFC, ARC"
              className="form-input"
            />
          </FormField>
          <FormField label="GSTIN / Registration Number" hint="Optional. Printed on invoices when available.">
            <input
              value={form.gstin}
              onChange={(event) => setForm({ ...form, gstin: event.target.value.toUpperCase() })}
              placeholder="e.g. 27AAACI1314G1Z3"
              className="form-input uppercase"
            />
          </FormField>
        </div>

        <FormField label="Billing Address">
          <textarea
            value={form.address}
            onChange={(event) => setForm({ ...form, address: event.target.value })}
            placeholder="Address printed in the 'Bill To' section of invoices"
            rows={3}
            className="form-input resize-none"
          />
        </FormField>

        <FormField label="Contact Details" hint="Optional contact person, phone or email printed on invoices.">
          <input
            value={form.contactDetails}
            onChange={(event) => setForm({ ...form, contactDetails: event.target.value })}
            placeholder="e.g. Debt Management Department"
            className="form-input"
          />
        </FormField>

        <div className="grid gap-4 lg:grid-cols-2">
          <div>
            <p className="mb-1.5 text-xs font-semibold text-slate-600">Associate Advocates</p>
            <div className="space-y-1.5 rounded-xl border border-slate-200 p-2.5">
              {advocates.length === 0 && <p className="p-2 text-sm text-slate-500">No advocates available.</p>}
              {advocates.map((advocate) => (
                <label
                  key={advocate.id}
                  className="flex cursor-pointer items-center gap-3 rounded-lg p-2 text-sm hover:bg-slate-50"
                >
                  <input
                    type="checkbox"
                    checked={form.advocateIds.includes(advocate.id)}
                    onChange={() => toggleAdvocate(advocate.id)}
                    className="h-4 w-4 accent-blue-700"
                  />
                  <span className="text-slate-700">{advocate.name}</span>
                </label>
              ))}
            </div>
          </div>

          <FormField
            label="Invoice Template"
            hint="Primary template based on the supplied source invoices. A companion Reimbursement Invoice template is added automatically; changing this affects new invoices only."
          >
            <select
              value={form.templateKey}
              onChange={(event) => setForm({ ...form, templateKey: event.target.value })}
              className="form-input bg-white"
            >
              {templateOptions.map((option) => (
                <option key={option.key} value={option.key}>
                  {option.label}
                </option>
              ))}
            </select>
          </FormField>
        </div>

        <div className="flex justify-end gap-3 border-t border-slate-100 pt-4">
          <Button variant="secondary" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button type="submit" loading={saving}>
            {company ? 'Save Changes' : 'Add Company'}
          </Button>
        </div>
      </form>
    </Modal>
  )
}
