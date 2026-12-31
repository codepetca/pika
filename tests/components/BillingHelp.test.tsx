import { render, screen } from '@testing-library/react'
import { expect, it } from 'vitest'
import BillingHelp from '@/app/billing/help/page'

it('offers public billing guidance without payment controls or account-specific links', () => {
  render(<BillingHelp />)

  expect(screen.getByRole('heading', { name: 'Billing help' })).toBeInTheDocument()
  expect(screen.getByText(/email alone/i)).toBeInTheDocument()
  expect(screen.getByText(/pay again/i)).toBeInTheDocument()
  expect(screen.getByText(/card details/i)).toBeInTheDocument()
  expect(screen.getAllByRole('link')).toHaveLength(2)
  expect(screen.getByRole('link', { name: 'Email info@codepet.ca' }))
    .toHaveAttribute('href', 'mailto:info@codepet.ca?subject=Pika%20billing%20support')
  expect(screen.getByRole('link', { name: 'Back to Pika' })).toHaveAttribute('href', '/')
  expect(screen.queryByRole('button')).not.toBeInTheDocument()
})
