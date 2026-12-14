import {
  EXPERIENCE_LEVELS,
  SEX_VALUES,
  TRAINING_GOALS,
  WEEKDAYS,
} from "@athleteos/schemas/profile";

interface ProfileFormDefaults {
  dateOfBirth?: string;
  sex?: string;
  heightCm?: number | string;
  currentWeightKg?: number | string;
  targetWeightKg?: number | string;
  estimatedBodyFatPct?: number | string;
  trainingGoal?: string;
  experienceLevel?: string;
  preferredTrainingDays?: string[];
  preferredStrengthDays?: string[];
  preferredRunDays?: string[];
  maxWeeklyTrainingDays?: number | string;
  maxWeeklyRunKm?: number | string;
  timezone?: string;
  injuryNotes?: string;
  healthNotes?: string;
}

interface ProfileFormProps {
  action: (formData: FormData) => Promise<void>;
  submitLabel: string;
  defaults?: ProfileFormDefaults;
}

const inputClass =
  "rounded-md border border-border-strong bg-background-elevated px-3 py-2 text-sm";
const sectionClass = "flex flex-col gap-4 rounded-lg border border-border p-4";
const labelClass = "text-sm font-medium";

const TRAINING_GOAL_LABELS: Record<string, string> = {
  build_endurance: "Build endurance",
  build_strength: "Build strength",
  lose_weight: "Lose weight",
  maintain: "Maintain",
  compete: "Compete",
};

const EXPERIENCE_LABELS: Record<string, string> = {
  beginner: "Beginner",
  intermediate: "Intermediate",
  advanced: "Advanced",
  elite: "Elite",
};

const WEEKDAY_LABELS: Record<string, string> = {
  mon: "Mon",
  tue: "Tue",
  wed: "Wed",
  thu: "Thu",
  fri: "Fri",
  sat: "Sat",
  sun: "Sun",
};

export function ProfileForm({ action, submitLabel, defaults = {} }: ProfileFormProps) {
  return (
    <form action={action} className="flex flex-col gap-6" data-testid="profile-form">
      <section className={sectionClass}>
        <h2 className="text-lg font-semibold">Identity</h2>
        <div className="grid grid-cols-2 gap-4">
          <label className="flex flex-col gap-1">
            <span className={labelClass}>Date of birth</span>
            <input
              type="date"
              name="dateOfBirth"
              defaultValue={defaults.dateOfBirth}
              className={inputClass}
            />
          </label>
          <label className="flex flex-col gap-1">
            <span className={labelClass}>Sex</span>
            <select
              name="sex"
              defaultValue={defaults.sex ?? ""}
              className={inputClass}
            >
              <option value="">—</option>
              {SEX_VALUES.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </label>
        </div>
      </section>

      <section className={sectionClass}>
        <h2 className="text-lg font-semibold">Body (required: height)</h2>
        <div className="grid grid-cols-2 gap-4">
          <label className="flex flex-col gap-1">
            <span className={labelClass}>Height (cm) *</span>
            <input
              type="number"
              name="heightCm"
              required
              min={100}
              max={250}
              step={0.1}
              defaultValue={defaults.heightCm ?? ""}
              className={inputClass}
            />
          </label>
          <label className="flex flex-col gap-1">
            <span className={labelClass}>Current weight (kg)</span>
            <input
              type="number"
              name="currentWeightKg"
              min={30}
              max={250}
              step={0.1}
              defaultValue={defaults.currentWeightKg ?? ""}
              className={inputClass}
            />
          </label>
          <label className="flex flex-col gap-1">
            <span className={labelClass}>Target weight (kg)</span>
            <input
              type="number"
              name="targetWeightKg"
              min={30}
              max={250}
              step={0.1}
              defaultValue={defaults.targetWeightKg ?? ""}
              className={inputClass}
            />
          </label>
          <label className="flex flex-col gap-1">
            <span className={labelClass}>Body fat %</span>
            <input
              type="number"
              name="estimatedBodyFatPct"
              min={2}
              max={60}
              step={0.1}
              defaultValue={defaults.estimatedBodyFatPct ?? ""}
              className={inputClass}
            />
          </label>
        </div>
      </section>

      <section className={sectionClass}>
        <h2 className="text-lg font-semibold">Training (required)</h2>
        <fieldset className="flex flex-col gap-2">
          <legend className={labelClass}>Goal *</legend>
          <div className="flex flex-wrap gap-3">
            {TRAINING_GOALS.map((g) => (
              <label key={g} className="flex items-center gap-2 text-sm">
                <input
                  type="radio"
                  name="trainingGoal"
                  value={g}
                  required
                  defaultChecked={defaults.trainingGoal === g}
                />
                {TRAINING_GOAL_LABELS[g]}
              </label>
            ))}
          </div>
        </fieldset>
        <fieldset className="flex flex-col gap-2">
          <legend className={labelClass}>Experience *</legend>
          <div className="flex flex-wrap gap-3">
            {EXPERIENCE_LEVELS.map((l) => (
              <label key={l} className="flex items-center gap-2 text-sm">
                <input
                  type="radio"
                  name="experienceLevel"
                  value={l}
                  required
                  defaultChecked={defaults.experienceLevel === l}
                />
                {EXPERIENCE_LABELS[l]}
              </label>
            ))}
          </div>
        </fieldset>
      </section>

      <section className={sectionClass}>
        <h2 className="text-lg font-semibold">Weekly preferences</h2>
        {(
          [
            ["preferredTrainingDays", "Training days", defaults.preferredTrainingDays],
            ["preferredStrengthDays", "Strength days", defaults.preferredStrengthDays],
            ["preferredRunDays", "Run days", defaults.preferredRunDays],
          ] as const
        ).map(([name, label, dflt]) => (
          <fieldset key={name} className="flex flex-col gap-2">
            <legend className={labelClass}>{label}</legend>
            <div className="flex flex-wrap gap-3">
              {WEEKDAYS.map((d) => (
                <label key={d} className="flex items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    name={name}
                    value={d}
                    defaultChecked={(dflt ?? []).includes(d)}
                  />
                  {WEEKDAY_LABELS[d]}
                </label>
              ))}
            </div>
          </fieldset>
        ))}
        <div className="grid grid-cols-2 gap-4">
          <label className="flex flex-col gap-1">
            <span className={labelClass}>Max training days / week</span>
            <input
              type="number"
              name="maxWeeklyTrainingDays"
              min={0}
              max={14}
              defaultValue={defaults.maxWeeklyTrainingDays ?? ""}
              className={inputClass}
            />
          </label>
          <label className="flex flex-col gap-1">
            <span className={labelClass}>Max run km / week</span>
            <input
              type="number"
              name="maxWeeklyRunKm"
              min={0}
              max={300}
              step={0.1}
              defaultValue={defaults.maxWeeklyRunKm ?? ""}
              className={inputClass}
            />
          </label>
          <label className="flex flex-col gap-1 col-span-2">
            <span className={labelClass}>Timezone (IANA, e.g. Europe/Sofia)</span>
            <input
              type="text"
              name="timezone"
              defaultValue={defaults.timezone ?? ""}
              className={inputClass}
            />
          </label>
        </div>
      </section>

      <section className={sectionClass}>
        <h2 className="text-lg font-semibold">Notes</h2>
        <label className="flex flex-col gap-1">
          <span className={labelClass}>Injury notes</span>
          <textarea
            name="injuryNotes"
            rows={3}
            maxLength={2000}
            defaultValue={defaults.injuryNotes ?? ""}
            className={inputClass}
          />
        </label>
        <label className="flex flex-col gap-1">
          <span className={labelClass}>Health notes</span>
          <textarea
            name="healthNotes"
            rows={3}
            maxLength={2000}
            defaultValue={defaults.healthNotes ?? ""}
            className={inputClass}
          />
        </label>
      </section>

      <button
        type="submit"
        className="self-start rounded-md bg-foreground px-4 py-2 text-sm font-semibold text-background"
      >
        {submitLabel}
      </button>
    </form>
  );
}
