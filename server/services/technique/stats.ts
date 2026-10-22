export { mean, nums, pearson, round, sd, welchT, percentile } from '../health/stats'
import { percentile } from '../health/stats'
export const median = (xs: number[]): number | null => percentile(xs, 0.5)
