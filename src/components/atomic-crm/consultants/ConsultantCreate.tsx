import { Form } from "ra-core";
import { Create } from "@/components/admin/create";
import { SaveButton } from "@/components/admin/form";
import { CancelButton } from "@/components/admin/cancel-button";
import { Card, CardContent } from "@/components/ui/card";
import { ConsultantInputs } from "./ConsultantInputs";
import { validateConsultantScopes } from "./consultantUtils";

export const ConsultantCreate = () => (
  <Create redirect="list" title="Berater anlegen">
    <Card className="max-w-3xl">
      <CardContent className="pt-6">
        <Form
          defaultValues={{
            status: "aktiv",
            does_selbstzahler: true,
            does_b2b: false,
            does_avgs: false,
          }}
          validate={validateConsultantScopes}
        >
          <ConsultantInputs />
          <div className="flex justify-end gap-2 mt-6">
            <CancelButton />
            <SaveButton />
          </div>
        </Form>
      </CardContent>
    </Card>
  </Create>
);
