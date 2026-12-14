import { saveVendor } from "@/app/actions";
import { SubmitButton } from "@/app/SubmitButton";

type VendorLike = {
  id?: string;
  name?: string | null;
  legalName?: string | null;
  contactPerson?: string | null;
  email?: string | null;
  phone?: string | null;
  address?: string | null;
  gstin?: string | null;
  pan?: string | null;
  bankAccountName?: string | null;
  bankAccountNumber?: string | null;
  bankIfsc?: string | null;
  bankName?: string | null;
  notes?: string | null;
};

function field(name: string, label: string, v?: string | null, type = "text") {
  return (
    <div>
      <label>{label}</label>
      <input name={name} type={type} defaultValue={v ?? ""} />
    </div>
  );
}

export function VendorForm({ vendor, readOnly = false }: { vendor?: VendorLike; readOnly?: boolean }) {
  return (
    <form action={saveVendor} className="card">
      <fieldset disabled={readOnly} style={{ border: 0, padding: 0, margin: 0 }}>
        {vendor?.id && <input type="hidden" name="id" value={vendor.id} />}
        <label>Vendor name *</label>
        <input name="name" defaultValue={vendor?.name ?? ""} required />
        <div className="row2">
          {field("legalName", "Legal name", vendor?.legalName)}
          {field("contactPerson", "Contact person", vendor?.contactPerson)}
        </div>
        <div className="row2">
          {field("email", "Email", vendor?.email, "email")}
          {field("phone", "Phone", vendor?.phone)}
        </div>
        <label>Address</label>
        <input name="address" defaultValue={vendor?.address ?? ""} />
        <div className="row2">
          {field("gstin", "GSTIN", vendor?.gstin)}
          {field("pan", "PAN", vendor?.pan)}
        </div>
        <h2 style={{ marginTop: 16 }}>Bank details</h2>
        <div className="row2">
          {field("bankName", "Bank name", vendor?.bankName)}
          {field("bankAccountName", "Account holder name", vendor?.bankAccountName)}
        </div>
        <div className="row2">
          {field("bankAccountNumber", "Account number", vendor?.bankAccountNumber)}
          {field("bankIfsc", "IFSC", vendor?.bankIfsc)}
        </div>
        <label>Notes</label>
        <input name="notes" defaultValue={vendor?.notes ?? ""} />
      </fieldset>
      {!readOnly && (
        <div style={{ marginTop: 16 }}>
          <SubmitButton pendingText="Saving…">Save vendor</SubmitButton>
        </div>
      )}
    </form>
  );
}
