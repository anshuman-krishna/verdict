// mozilla's words for what leaves the browser once one of the two network switches is on: who
// reviewed the product on the page, and which product it was
const SERVICE_DATA = ["browsingActivity", "websiteContent"];

// goes in the firefox manifest, and the install prompt repeats it
export function dataCollectionPermissions(
  serviceOrigin: string | null,
): { required: string[]; optional?: string[] } {
  return serviceOrigin === null
    ? { required: ["none"] }
    : { required: ["none"], optional: SERVICE_DATA };
}

// firefox asks about the data together with the host, and chrome refuses a request that mentions it
export function servicePermissions(
  origins: string[],
  firefox: boolean = import.meta.env.FIREFOX,
): { origins: string[]; data_collection?: string[] } {
  return firefox ? { origins, data_collection: SERVICE_DATA } : { origins };
}
