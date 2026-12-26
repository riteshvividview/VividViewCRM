// The database rolls the first request back before requesting acknowledgement.
export async function saveWithPayrollWarning(url: string, init: RequestInit & { body: string }) {
  const response = await fetch(url, init);
  if (response.ok || !url.includes("/hrms/") || (!url.includes("/employees/") && !url.includes("/records/exits")))
    return response;
  const message = (
    await response
      .clone()
      .json()
      .catch(() => null)
  )?.error;
  const prefix = "Review approved payroll: ";
  if (typeof message !== "string" || !message.startsWith(prefix)) return response;
  const periods = message.slice(prefix.length);
  if (
    !window.confirm(
      "Approved payroll may be affected for " +
        periods +
        ". Check the employee’s payslips and final settlement. Approved payroll will remain unchanged. Continue and record this review?",
    )
  )
    return response;
  return fetch(url, { ...init, body: JSON.stringify({ ...JSON.parse(init.body), payroll_ack: periods }) });
}
