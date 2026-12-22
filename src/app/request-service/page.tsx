import { RequestServiceForm } from '@/components/RequestServiceForm';
import { StatusBadge } from '@/components/StatusBadge';

export default function RequestServicePage() {
  return (
    <div className="max-w-3xl mx-auto space-y-6">
      <div className="space-y-2">
        <StatusBadge variant="indigo">Public Customer Form</StatusBadge>
        <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900">
          Request a Service
        </h1>
        <p className="text-sm text-slate-600 leading-relaxed">
          Submit your requirement below. Our system validates uniqueness at the database level
          (one enquiry per mobile number per service) and automatically delivers your lead to
          three eligible service providers according to persistent allocation rules.
        </p>
      </div>

      <RequestServiceForm />
    </div>
  );
}
