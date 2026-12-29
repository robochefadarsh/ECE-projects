#include "ultrasonic.h"

void ultrasonic_init_placeholder(void) {
    /*
     * Configure TRIG pin as LOW output, ECHO pin as input.
     * Configure Timer 0 in Mode 1 (16-bit timer) with timeout guard.
     * Unimplemented intentionally until physical pin assignment is verified.
     */
}

unsigned char ultrasonic_read_cm_placeholder(unsigned int *out_distance_cm) {
    /*
     * Return 1 if a valid echo between 2 cm and 400 cm is measured.
     * Return 0 on echo timeout or out-of-range reading.
     * Never write 0 cm as a substitute for a timeout.
     */
    (void)out_distance_cm;
    return 0;
}
