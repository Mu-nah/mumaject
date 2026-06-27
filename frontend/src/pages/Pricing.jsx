import { useState } from 'react'
import { Check, Zap, Building2, Sparkles, Loader2 } from 'lucide-react'
import toast from '../utils/toast'
import { aiCreateCheckout } from '../utils/api'

const PLANS = [
  {
    id:       'free',
    name:     'Free',
    price:    0,
    icon:     null,
    gradient: 'from-slate-400 to-slate-500',
    description: 'Everything you need to get started',
    cta:      'Current plan',
    ctaStyle: 'btn-secondary w-full justify-center py-3 cursor-default',
    features: [
      '5 document sends / month',
      '3 templates',
      'PDF conversion (Word, Excel, Images)',
      'Document editor',
      'Meeting recorder (no cloud save)',
      '30 min recording storage',
    ],
    missing: [
      'AI meeting summaries',
      'Unlimited sends & templates',
      'OCR conversion',
      'Team workspaces',
    ],
  },
  {
    id:       'pro',
    name:     'Pro',
    price:    12,
    icon:     Zap,
    gradient: 'from-primary to-accent',
    highlight: true,
    description: 'For professionals who move fast',
    cta:      'Upgrade to Pro',
    ctaStyle: 'btn-primary w-full justify-center py-3',
    features: [
      'Unlimited document sends',
      'Unlimited templates',
      'All conversions + OCR',
      'Document editor',
      'AI meeting summaries & action items',
      '10 GB recording storage',
      'Custom email branding',
      'Priority processing',
    ],
    missing: [
      'Team workspaces',
      'API access',
    ],
  },
  {
    id:       'business',
    name:     'Business',
    price:    29,
    icon:     Building2,
    gradient: 'from-violet-500 to-purple-600',
    description: 'For teams that collaborate daily',
    cta:      'Upgrade to Business',
    ctaStyle: 'w-full justify-center py-3 inline-flex cursor-pointer items-center gap-2 rounded-xl border-2 border-primary px-4 text-sm font-semibold text-primary transition-all hover:bg-primary hover:text-primary-foreground active:scale-[0.97]',
    features: [
      'Everything in Pro',
      'Team workspaces (multi-user)',
      'Shared templates & submissions',
      'Audit logs',
      'API access',
      'Dedicated support',
      'Custom integrations',
      'SLA guarantee',
    ],
    missing: [],
  },
]

function PlanCard({ plan, identity, currentPlan, onUpgrade, upgrading }) {
  const Icon    = plan.icon
  const isPro   = plan.id !== 'free'
  const isCurrent = plan.id === currentPlan
  const isUpgrading = upgrading === plan.id

  return (
    <div className={`card relative flex flex-col p-6 transition-smooth ${
      plan.highlight
        ? 'border-primary shadow-elegant ring-2 ring-primary/20'
        : 'hover:shadow-elegant hover:-translate-y-1'
    }`}>
      {plan.highlight && (
        <div className="absolute -top-3.5 left-1/2 -translate-x-1/2">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-primary px-3 py-1 text-xs font-semibold text-primary-foreground shadow-soft">
            <Sparkles className="h-3 w-3" />
            Most Popular
          </span>
        </div>
      )}

      {/* Header */}
      <div className="mb-5">
        <div className={`mb-3 flex h-11 w-11 items-center justify-center rounded-2xl bg-gradient-to-br ${plan.gradient} shadow-soft`}>
          {Icon
            ? <Icon className="h-5 w-5 text-white" />
            : <span className="text-sm font-bold text-white">F</span>
          }
        </div>
        <h3 className="font-display text-xl font-bold text-foreground">{plan.name}</h3>
        <p className="mt-0.5 text-sm text-muted-foreground">{plan.description}</p>
        <div className="mt-4 flex items-end gap-1">
          <span className="font-display text-4xl font-bold text-foreground">${plan.price}</span>
          <span className="mb-1 text-sm text-muted-foreground">/month</span>
        </div>
      </div>

      {/* CTA */}
      <button
        disabled={isCurrent || isUpgrading || plan.id === 'free'}
        onClick={() => isPro && !isCurrent && onUpgrade(plan.id)}
        className={plan.ctaStyle + (isCurrent || plan.id === 'free' ? ' opacity-60' : '')}
      >
        {isUpgrading
          ? <><Loader2 className="h-4 w-4 animate-spin" />Redirecting…</>
          : isCurrent
          ? 'Current plan'
          : plan.cta
        }
      </button>

      {/* Divider */}
      <div className="my-5 h-px bg-border" />

      {/* Features */}
      <ul className="flex-1 space-y-2.5">
        {plan.features.map((f) => (
          <li key={f} className="flex items-start gap-2 text-sm text-foreground">
            <Check className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
            {f}
          </li>
        ))}
        {plan.missing.map((f) => (
          <li key={f} className="flex items-start gap-2 text-sm text-muted-foreground line-through">
            <Check className="mt-0.5 h-4 w-4 shrink-0 opacity-30" />
            {f}
          </li>
        ))}
      </ul>
    </div>
  )
}

export default function Pricing({ identity, onRequireAuth }) {
  const [upgrading, setUpgrading] = useState(null)
  const currentPlan = 'free' // TODO: read from supabase user_subscriptions

  const handleUpgrade = async (planId) => {
    if (!identity || identity.mode !== 'profile') {
      onRequireAuth?.('login')
      return
    }
    setUpgrading(planId)
    try {
      const res = await aiCreateCheckout(identity.user.email, identity.userId, planId)
      window.location.href = res.data.url
    } catch (err) {
      toast.error(err.response?.data?.detail || 'Could not start checkout — make sure Stripe is configured')
    } finally {
      setUpgrading(null)
    }
  }

  return (
    <div className="animate-fade-up py-10">
      {/* Header */}
      <div className="mb-12 text-center">
        <div className="mb-4 inline-flex items-center gap-2 rounded-full border border-border bg-secondary/50 px-4 py-1.5 text-xs font-semibold text-muted-foreground">
          <Sparkles className="h-3.5 w-3.5 text-primary" />
          Simple, transparent pricing
        </div>
        <h1 className="font-display text-4xl font-bold tracking-tight text-foreground sm:text-5xl">
          Plans that grow with you
        </h1>
        <p className="mx-auto mt-4 max-w-xl text-base text-muted-foreground">
          Start free — no credit card required. Upgrade when you need more power, AI, or team features.
        </p>
      </div>

      {/* Plan cards */}
      <div className="grid grid-cols-1 gap-6 md:grid-cols-3">
        {PLANS.map((plan) => (
          <PlanCard
            key={plan.id}
            plan={plan}
            identity={identity}
            currentPlan={currentPlan}
            onUpgrade={handleUpgrade}
            upgrading={upgrading}
          />
        ))}
      </div>

      {/* Feature comparison note */}
      <div className="mt-12 rounded-2xl border border-border bg-secondary/30 p-6">
        <h2 className="mb-4 font-display text-lg font-semibold text-foreground">All plans include</h2>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {[
            'SSL encryption',
            'GDPR compliant',
            'Auto-save',
            '99.9% uptime',
            'Secure file storage',
            'Email support',
            'Regular updates',
            'Cancel anytime',
          ].map((item) => (
            <div key={item} className="flex items-center gap-2 text-sm text-muted-foreground">
              <Check className="h-4 w-4 shrink-0 text-primary" />
              {item}
            </div>
          ))}
        </div>
      </div>

      {/* FAQ */}
      <div className="mt-10 space-y-4">
        <h2 className="font-display text-lg font-semibold text-foreground">Frequently asked</h2>
        {[
          { q: 'Can I cancel anytime?', a: 'Yes. Cancel from your account settings — your plan stays active until the end of the billing period.' },
          { q: 'What counts as a "document send"?', a: 'Each time you send a template for signing to one or more signers counts as one send.' },
          { q: 'How does AI summarization work?', a: 'After a meeting recording with a transcript, click "AI Summary" — it uses Claude to generate a summary, action items, and key topics in seconds.' },
          { q: 'Can I switch plans?', a: 'Upgrade or downgrade anytime. Downgrades take effect at the next billing cycle.' },
        ].map(({ q, a }) => (
          <div key={q} className="card p-5">
            <p className="font-semibold text-foreground">{q}</p>
            <p className="mt-1.5 text-sm text-muted-foreground">{a}</p>
          </div>
        ))}
      </div>
    </div>
  )
}
