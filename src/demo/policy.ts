/** The toll table the demo starts with. Read from top to bottom: the first line that matches decides, no match is a no. */
export const DEFAULT_POLICY = `allow  list_customers    max 60 calls/hour
allow  read_customer     max 60 calls/hour
allow  delete_customers  when expected_rows <= 10  max 20 expected_rows/day
ask    delete_customers
deny   export_customers
`;
