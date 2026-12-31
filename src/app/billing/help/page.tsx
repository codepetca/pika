'use client'

import Link from 'next/link'
import { PikaLogo } from '@/components/PikaLogo'
import { Card, buttonVariants } from '@/ui'

export default function BillingHelp() {
  return (
    <main className="flex min-h-screen items-center justify-center bg-page px-4 py-10">
      <Card className="w-full max-w-md p-6 text-text-default sm:p-8">
        <div className="flex items-center gap-3">
          <span aria-hidden="true"><PikaLogo className="h-8 w-8" /></span>
          <h1 className="text-2xl font-bold">Billing help</h1>
        </div>
        <p className="mt-4 text-sm text-text-muted">
          Can’t open Plans and billing? Email us from your Pika address if you can.
          If you’ve lost access to that inbox, let us know. We’ll need to verify your account.
        </p>
        <h2 className="mt-5 font-semibold">Stop renewal</h2>
        <p className="mt-1 text-sm text-text-muted">
          Ask to cancel at the end of your paid term. An email alone doesn’t cancel
          your subscription. Look for confirmation from Pika.
        </p>
        <h2 className="mt-5 font-semibold">Check a payment or get an invoice</h2>
        <p className="mt-1 text-sm text-text-muted">
          Include the payment date and invoice number if you have them.
          If you’re unsure a payment went through, don’t pay again while we check.
        </p>
        <p className="mt-5 text-sm">
          Leave out card details, passwords, verification codes and student information.
        </p>
        <a className={buttonVariants({ fullWidth: true, className: 'mt-5' })}
          href="mailto:info@codepet.ca?subject=Pika%20billing%20support">
          Email info@codepet.ca
        </a>
        <Link
          href="/"
          prefetch={false}
          className={buttonVariants({ variant: 'ghost', fullWidth: true, className: 'mt-2' })}
        >
          Back to Pika
        </Link>
      </Card>
    </main>
  )
}
