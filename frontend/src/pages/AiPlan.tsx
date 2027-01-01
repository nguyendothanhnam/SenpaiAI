import { AiPlansPanel } from '../components/AiPlansPanel'
import { Membership } from '../features/payments/Membership'
import { PlanHeaderTabs } from '../features/payments/ui'

export default function AiPlan({ uid }: { uid: number }) {
  return <div className="pay-page mx-auto max-w-6xl space-y-4">
    <PlanHeaderTabs uid={uid} active="overview" />
    <Membership uid={uid} standalone />
    <AiPlansPanel userId={uid} />
  </div>
}
