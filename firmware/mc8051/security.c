#include "security.h"

void security_init(void) {
    /* Initialize buzzer and indicator LED pins to safe/off state once verified. */
}

SecurityState security_classify(unsigned int distance_cm,
                                SecurityState prev_state,
                                unsigned int *event_count) {
    SecurityState next = prev_state;

    if (prev_state == SEC_DANGER) {
        if (distance_cm > (CHIMERA_DANGER_CM + CHIMERA_HYSTERESIS_CM)) {
            next = (distance_cm <= CHIMERA_WARNING_CM) ? SEC_WARNING : SEC_SAFE;
        }
    } else if (prev_state == SEC_WARNING) {
        if (distance_cm < CHIMERA_DANGER_CM) {
            next = SEC_DANGER;
        } else if (distance_cm > (CHIMERA_WARNING_CM + CHIMERA_HYSTERESIS_CM)) {
            next = SEC_SAFE;
        }
    } else {
        if (distance_cm < CHIMERA_DANGER_CM) {
            next = SEC_DANGER;
        } else if (distance_cm <= CHIMERA_WARNING_CM) {
            next = SEC_WARNING;
        } else {
            next = SEC_SAFE;
        }
    }

    if ((next == SEC_WARNING || next == SEC_DANGER) && next != prev_state && event_count != 0) {
        (*event_count)++;
    }
    return next;
}

void security_update_outputs_placeholder(SecurityState state) {
    /*
     * Drive 5V active buzzer and status LEDs once pin mapping and
     * active-HIGH vs active-LOW polarity are verified on the trainer board.
     *   SEC_SAFE:         Buzzer OFF, Green LED ON
     *   SEC_WARNING:      Buzzer OFF/Pulse (policy), Amber LED ON
     *   SEC_DANGER:       Buzzer ON, Red LED ON
     *   SEC_SENSOR_ERROR: Buzzer OFF, Error indicator
     */
    (void)state;
}
