import { useEffect, useState, type FormEvent } from 'react'
import type { Advocate, AdvocatePayload } from '@advocatedesk/shared'
import { advocateService } from '../../services/advocateService'
import { errorMessage } from '../../services/api'
import { Modal } from '../../components/ui/Modal'
import { Button } from '../../components/ui/Button'
import { FormField, InlineNotice } from '../../components/ui/Feedback'

const emptyForm: AdvocatePayload = {
  name: '',
  qualification: '',
  address: '',
  phone: '',
  email: '',
  panNumber: '',
}

export default function AdvocateFormModal({
  open,
  advocate,
  onClose,
  onSaved,
}: {
  open: boolean
  advocate: Advocate | null
  onClose: () => void
  onSaved: (advocate: Advocate) => void
}) {
  const [form, setForm] = useState<AdvocatePayload>(emptyForm)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!open) return
    setError(null)
    setForm(
      advocate
        ? {
            name: advocate.name,
            qualification: advocate.qualification,
            address: advocate.address,
            phone: advocate.phone,
            email: advocate.email,
            panNumber: advocate.panNumber,
          }
        : emptyForm,
    )
  }, [open, advocate])

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!form.name.trim()) {
      setError('Advocate name is required.')
      return
    }
    if (!form.qualification.trim()) {
      setError('Qualification is required.')
      return
    }
    setSaving(true)
    setError(null)
    try {
      const saved = advocate
        ? await advocateService.update(advocate.id, form)
        : await advocateService.create(form)
      onSaved(saved)
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setSaving(false)
    }
  }

  return (
    <Modal
      open={open}
      onClose={saving ? () => undefined : onClose}
      title={advocate ? 'Edit Advocate' : 'Add New Advocate'}
      subtitle="Enter the advocate's professional details. These appear on invoice letterheads."
      size="md"
      footer={null}
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        {error && <InlineNotice tone="danger">{error}</InlineNotice>}

        <FormField label="Full Name" required>
          <input
            required
            value={form.name}
            onChange={(event) => setForm({ ...form, name: event.target.value })}
            placeholder="e.g. Noor Mohammad"
            className="form-input"
          />
        </FormField>

        <div className="grid gap-4 sm:grid-cols-2">
          <FormField label="Qualification" required>
            <input
              required
              value={form.qualification}
              onChange={(event) => setForm({ ...form, qualification: event.target.value })}
              placeholder="e.g. B.A., LL.B., LL.M."
              className="form-input"
            />
          </FormField>
          <FormField label="PAN Number" hint="Printed on tax invoices. Format: ABCDE1234F">
            <input
              value={form.panNumber}
              onChange={(event) => setForm({ ...form, panNumber: event.target.value.toUpperCase() })}
              placeholder="e.g. EMAPM8667R"
              maxLength={10}
              className="form-input uppercase"
            />
          </FormField>
        </div>

        <FormField label="Office Address">
          <textarea
            value={form.address}
            onChange={(event) => setForm({ ...form, address: event.target.value })}
            placeholder="Enter office address printed on invoices"
            rows={3}
            className="form-input resize-none"
          />
        </FormField>

        <div className="grid gap-4 sm:grid-cols-2">
          <FormField label="Phone Number" hint="Comma-separated numbers are allowed">
            <input
              value={form.phone}
              onChange={(event) => setForm({ ...form, phone: event.target.value })}
              placeholder="e.g. 7620144709, 8975890867"
              className="form-input"
            />
          </FormField>
          <FormField label="Email Address">
            <input
              type="email"
              value={form.email}
              onChange={(event) => setForm({ ...form, email: event.target.value })}
              placeholder="e.g. advocate@example.com"
              className="form-input"
            />
          </FormField>
        </div>

        <div className="flex justify-end gap-3 border-t border-slate-100 pt-4">
          <Button variant="secondary" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button type="submit" loading={saving}>
            {advocate ? 'Save Changes' : 'Add Advocate'}
          </Button>
        </div>
      </form>
    </Modal>
  )
}
