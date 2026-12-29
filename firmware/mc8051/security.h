#ifndef CHIMERA_X_SECURITY_H
#define CHIMERA_X_SECURITY_H

typedef enum {
    SEC_SAFE = 0,
    SEC_WARNING = 1,
    SEC_DANGER = 2,
    SEC_SENSOR_ERROR = 3
} SecurityState;

/* Default authoritative thresholds (cm) with hysteresis band */
#define CHIMERA_WARNING_CM     100
#define CHIMERA_DANGER_CM       30
#define CHIMERA_HYSTERESIS_CM    3

void security_init(void);
SecurityState security_classify(unsigned int distance_cm,
                                SecurityState prev_state,
                                unsigned int *event_count);
void security_update_outputs_placeholder(SecurityState state);

#endif
