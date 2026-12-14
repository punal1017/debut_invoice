import { requireUser } from "@/lib/auth";
import { VendorForm } from "@/app/vendors/VendorForm";

export const dynamic = "force-dynamic";

export default async function NewVendorPage() {
  await requireUser(["SUBMITTER", "HR", "ADMIN", "APPROVER"]);
  return (
    <div>
      <h1>Add vendor</h1>
      <VendorForm />
    </div>
  );
}
