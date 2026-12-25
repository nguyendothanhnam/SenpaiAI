import { AiPlansPanel } from '../components/AiPlansPanel'
import { Membership } from '../features/payments/Membership'

export default function AiPlan({ uid }: { uid: number }) {
  return <div className="mx-auto max-w-4xl space-y-5 text-[color:var(--text)]">
    <Membership uid={uid} standalone />
    <AiPlansPanel userId={uid} />
  </div>
}
