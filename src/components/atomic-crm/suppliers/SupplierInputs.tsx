import { email, required } from "ra-core";
import { SelectInput } from "@/components/admin/select-input";
import { TextInput } from "@/components/admin/text-input";
import {
  SUPPLIER_CATEGORY_CHOICES,
  SUPPLIER_STATUS_CHOICES,
} from "../ewu/ewuOptions";

export const SupplierInputs = () => (
  <div className="flex flex-col gap-4">
    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
      <TextInput source="name" validate={required()} helperText={false} />
      <SelectInput
        source="category"
        choices={SUPPLIER_CATEGORY_CHOICES}
        defaultValue="sonstiges"
        validate={required()}
        helperText={false}
      />
      <TextInput source="contact_name" helperText={false} />
      <SelectInput
        source="status"
        choices={SUPPLIER_STATUS_CHOICES}
        defaultValue="aktiv"
        validate={required()}
        helperText={false}
      />
      <TextInput source="email" validate={email()} helperText={false} />
      <TextInput source="phone" helperText={false} />
      <TextInput source="website" helperText={false} />
      <TextInput source="address" helperText={false} />
      <TextInput source="zipcode" helperText={false} />
      <TextInput source="city" helperText={false} />
    </div>
    <TextInput source="terms" multiline rows={2} helperText={false} />
    <TextInput source="notes" multiline rows={3} helperText={false} />
  </div>
);
