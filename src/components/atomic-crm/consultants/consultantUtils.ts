export const validateConsultantScopes = (values: Record<string, any>) => {
  if (!values.does_avgs && !values.does_selbstzahler && !values.does_b2b) {
    return {
      does_selbstzahler:
        "Bitte mindestens einen Bereich auswählen (Selbstzahler, B2B oder AVGS).",
    };
  }
  return {};
};
