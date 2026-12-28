import { required, useTranslate } from "ra-core";
import { BooleanInput } from "@/components/admin/boolean-input";
import { SelectInput } from "@/components/admin/select-input";
import { TextInput } from "@/components/admin/text-input";
import { Separator } from "@/components/ui/separator";
import { CONSULTANT_STATUS_CHOICES } from "../ewu/ewuOptions";

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const validateOptionalUuid = (value?: string | null) => {
  if (!value) return undefined;
  if (!UUID_REGEX.test(value.trim())) {
    return "Bitte eine gültige CDS-Profil-UUID eingeben oder das Feld leer lassen.";
  }
  return undefined;
};

export const ConsultantInputs = () => {
  const translate = useTranslate();
  return (
    <div className="flex flex-col gap-6">
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <TextInput
          source="full_name"
          validate={required()}
          helperText={false}
        />
        <TextInput
          source="short_code"
          helperText="Optionales Kürzel, z. B. JW oder AK"
        />
        <TextInput source="email" type="email" helperText={false} />
        <SelectInput
          source="status"
          choices={CONSULTANT_STATUS_CHOICES}
          defaultValue="aktiv"
          validate={required()}
          helperText={false}
        />
      </div>

      <Separator />

      <div className="flex flex-col gap-3">
        <h6 className="text-sm font-semibold">
          {translate("resources.cds_consultants.fields.scopes", {
            _: "Einsatzbereiche (mindestens einer erforderlich)",
          })}
        </h6>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <BooleanInput
            source="does_selbstzahler"
            defaultValue={true}
            helperText="Privatkunden / Selbstzahler"
          />
          <BooleanInput
            source="does_b2b"
            defaultValue={false}
            helperText="Firmenkunden / Workshops"
          />
          <BooleanInput
            source="does_avgs"
            defaultValue={false}
            helperText="AVGS-Coaching im CDS"
          />
        </div>
      </div>

      <Separator />

      <div className="grid grid-cols-1 gap-4">
        <TextInput
          source="cds_profile_id"
          validate={validateOptionalUuid}
          helperText="Optional: UUID aus dem CDS (public.profiles.id). Für reine Selbstzahler- oder B2B-Berater ohne AVGS leer lassen."
        />
        <TextInput source="notes" multiline rows={3} helperText={false} />
      </div>
    </div>
  );
};
