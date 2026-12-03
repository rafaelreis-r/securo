import type { Transaction } from '@/types'

/** Minimal account shape the drill-down needs to say how a transaction was paid. */
export interface DrillAccount {
  id: string
  name: string
  type: string
}

const INSTALLMENT_SUFFIX = /\s*\d{1,2}\/\d{1,2}\s*$/
const DOCUMENT_SUFFIX = /\s+[\d.\-/]{11,18}\s*$/
const BANK_PREFIX = /^(pix enviado|pagamento de pix qr code|pix autom[aá]tico|pagamento de boleto|sa[ií]da)\s+/i

/**
 * The place a transaction was spent at: the payee when it has a real name,
 * otherwise the bank description without the bank's prefix, the installment
 * counter ("03/06") and a trailing CPF/CNPJ, so every installment and every
 * Pix to the same place lands on one row.
 */
export function establishmentOf(tx: Pick<Transaction, 'payee_name' | 'description'>): string {
  const payee = tx.payee_name?.trim()
  if (payee && !/^[\d.\-/ ]+$/.test(payee)) return payee.toUpperCase()
  const cleaned = (tx.description ?? '')
    .replace(BANK_PREFIX, '')
    .replace(INSTALLMENT_SUFFIX, '')
    .replace(DOCUMENT_SUFFIX, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toUpperCase()
  return cleaned || '—'
}

type PaymentMethod = { kind: 'card'; last4: string | null } | { kind: 'pix' } | { kind: 'boleto' } | { kind: 'debit' }

/** How a transaction was paid, from its account type, card number and bank description. */
export function paymentMethodOf(tx: Pick<Transaction, 'description' | 'card_masked_number'>, account?: DrillAccount): PaymentMethod {
  if (account?.type === 'credit_card') {
    const digits = (tx.card_masked_number ?? '').replace(/\D/g, '')
    return { kind: 'card', last4: digits ? digits.slice(-4) : null }
  }
  const description = tx.description ?? ''
  if (/^(pix|pagamento de pix)/i.test(description)) return { kind: 'pix' }
  if (/^pagamento de boleto/i.test(description)) return { kind: 'boleto' }
  return { kind: 'debit' }
}


/**
 * What a transaction counts for in its category, in the display currency: its
 * amount less what linked reimbursements pay back, as the category totals
 * count it.
 */
export function countedAmountOf(tx: Pick<Transaction, 'amount' | 'amount_primary' | 'reimbursement_role' | 'reimbursement_net'>): number {
  const shown = Number(tx.amount_primary ?? tx.amount)
  if (tx.reimbursement_role !== 'anchor' || tx.reimbursement_net === null || tx.reimbursement_net === undefined) return shown
  const own = Number(tx.amount)
  return own === 0 ? shown : shown * (Number(tx.reimbursement_net) / own)
}
