import { required, useTranslate } from "ra-core";
import { AutocompleteArrayInput } from "@/components/admin/autocomplete-array-input";
import { AutocompleteInput } from "@/components/admin/autocomplete-input";
import { ReferenceArrayInput } from "@/components/admin/reference-array-input";
import { ReferenceInput } from "@/components/admin/reference-input";
import { TextInput } from "@/components/admin/text-input";
import { NumberInput } from "@/components/admin/number-input";
import { DateInput } from "@/components/admin/date-input";
import { SelectInput } from "@/components/admin/select-input";
import { Separator } from "@/components/ui/separator";
import { useIsMobile } from "@/hooks/use-mobile";

import { useConfigurationContext } from "../root/ConfigurationContext";
import { AutocompleteCompanyInput } from "../companies/AutocompleteCompanyInput.tsx";
import { AutocompleteContactInput } from "../contacts/AutocompleteContactInput.tsx";
import {
  CONSULTANT_FEE_MODE_CHOICES,
  CUSTOMER_VAT_TREATMENT_CHOICES,
  DURCHFUEHRUNGSFORM_CHOICES,
  formatConsultantLabel,
  GESCHAEFTSTYP_CHOICES,
  LEAD_QUELLE_CHOICES,
  RECHNUNGSTRAEGER_CHOICES,
} from "../ewu/ewuOptions";
import { validateClosingDate } from "./dealUtils";

export const DealInputs = () => {
  const isMobile = useIsMobile();
  return (
    <div className="flex flex-col gap-8 p-1">
      <DealInfoInputs />

      <div className={`flex gap-6 ${isMobile ? "flex-col" : "flex-row"}`}>
        <DealLinkedToInputs />
        <Separator orientation={isMobile ? "horizontal" : "vertical"} />
        <DealMiscInputs />
      </div>

      <Separator />
      <DealEwuMandatoryInputs />
    </div>
  );
};

const DealInfoInputs = () => {
  return (
    <div className="flex flex-col gap-4 flex-1">
      <TextInput source="name" validate={required()} helperText={false} />
      <TextInput source="description" multiline rows={3} helperText={false} />
    </div>
  );
};

const DealLinkedToInputs = () => {
  const translate = useTranslate();
  return (
    <div className="flex flex-col gap-4 flex-1">
      <h6 className="text-lg font-semibold">
        {translate("resources.deals.inputs.linked_to")}
      </h6>
      <ReferenceInput source="company_id" reference="companies">
        <AutocompleteCompanyInput
          label="resources.deals.fields.company_id"
          validate={required()}
          modal
        />
      </ReferenceInput>

      <ReferenceArrayInput source="contact_ids" reference="contacts_summary">
        <AutocompleteContactInput label="resources.deals.fields.contact_ids" />
      </ReferenceArrayInput>
    </div>
  );
};

const DealMiscInputs = () => {
  const { dealStages, dealCategories } = useConfigurationContext();
  const translate = useTranslate();
  return (
    <div className="flex flex-col gap-4 flex-1">
      <h6 className="text-lg font-semibold">
        {translate("resources.deals.field_categories.misc")}
      </h6>

      <AutocompleteArrayInput
        source="categories"
        choices={dealCategories}
        optionText="label"
        optionValue="value"
        helperText={false}
      />
      <NumberInput
        source="amount"
        defaultValue={0}
        helperText={false}
        validate={required()}
      />
      <DateInput
        validate={validateClosingDate}
        source="expected_closing_date"
        helperText={false}
      />
      <SelectInput
        source="stage"
        choices={dealStages}
        optionText="label"
        optionValue="value"
        defaultValue="opportunity"
        helperText={false}
        validate={required()}
      />
    </div>
  );
};

const DealEwuMandatoryInputs = () => {
  const translate = useTranslate();
  return (
    <div className="flex flex-col gap-4">
      <h6 className="text-lg font-semibold">
        {translate("resources.deals.field_categories.ewu", {
          _: "EWU-Auftragsdaten (Pflicht für CDS)",
        })}
      </h6>
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <SelectInput
          source="geschaeftstyp"
          choices={GESCHAEFTSTYP_CHOICES}
          defaultValue="b2b"
          validate={required()}
          helperText={false}
        />
        <SelectInput
          source="durchfuehrungsform"
          choices={DURCHFUEHRUNGSFORM_CHOICES}
          defaultValue="einzel"
          validate={required()}
          helperText={false}
        />
        <SelectInput
          source="lead_quelle"
          choices={LEAD_QUELLE_CHOICES}
          defaultValue="ewu"
          validate={required()}
          helperText={false}
        />
        <SelectInput
          source="rechnungstraeger"
          choices={RECHNUNGSTRAEGER_CHOICES}
          defaultValue="ewu_dr_wallberg_partner_gmbh"
          validate={required()}
          helperText={false}
        />
        <ReferenceInput
          source="consultant_id"
          reference="cds_consultants"
          filter={{ status: "aktiv" }}
          sort={{ field: "full_name", order: "ASC" }}
          perPage={200}
        >
          <AutocompleteInput
            label="resources.deals.fields.consultant_id"
            optionText={formatConsultantLabel}
            helperText="AVGS-, Selbstzahler- und B2B-Berater (Pflicht vor CDS-Übergabe)"
          />
        </ReferenceInput>
        <ReferenceInput
          source="sourced_by_consultant_id"
          reference="cds_consultants"
          filter={{ status: "aktiv" }}
          sort={{ field: "full_name", order: "ASC" }}
          perPage={200}
        >
          <AutocompleteInput
            label="resources.deals.fields.sourced_by_consultant_id"
            optionText={formatConsultantLabel}
            helperText="Optional: Akquirierender Berater bei Eigenakquise"
          />
        </ReferenceInput>
      </div>

      <details className="rounded-md border p-3">
        <summary className="cursor-pointer text-sm font-medium">
          Leistungszeitraum, Beraterhonorar &amp; USt (für CDS-Übergabe)
        </summary>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mt-4">
          <DateInput
            source="service_from"
            helperText="Pflicht nach § 14 UStG vor CDS-Übergabe"
          />
          <DateInput
            source="service_to"
            helperText="Pflicht nach § 14 UStG vor CDS-Übergabe"
          />
          <SelectInput
            source="consultant_fee_mode"
            choices={CONSULTANT_FEE_MODE_CHOICES}
            defaultValue="fixed_unit_rate"
            helperText={false}
          />
          <SelectInput
            source="customer_vat_treatment"
            choices={CUSTOMER_VAT_TREATMENT_CHOICES}
            defaultValue="taxable_19"
            helperText="Bei Selbstzahler/B2B gilt konservativ 19 % USt"
          />
          <NumberInput
            source="consultant_net_rate_eur"
            helperText="Netto-Honorarsatz bzw. Pauschale (EUR)"
          />
          <NumberInput
            source="consultant_share_percent"
            helperText="Anteil bei Umsatzbeteiligung (0 bis 100 %)"
          />
          <NumberInput
            source="acquisition_bonus_net_eur"
            helperText="Optional: Akquisebonus Netto (EUR)"
          />
        </div>
      </details>
    </div>
  );
};
