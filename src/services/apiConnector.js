import axios from "axios"

export const axiosInstance = axios.create({ timeout: 20000 })

export const apiConnector = (
  method,
  url,
  bodyData,
  headers,
  params,
  options = {}
) => {
  return axiosInstance({
    ...options,
    method: `${method}`,
    url: `${url}`,
    data: bodyData ? bodyData : null,
    headers: headers ? headers : null,
    params: params ? params : null,
  })
}
